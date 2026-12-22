// Regime tributário da empresa na data da operação: a ÚNICA regra usada pela DPS, NF-e, prévia, conferência e tela
// (o servidor manda esta mesma função para a página; por isso ela não pode usar nada de fora dela).
/**
 * emp: cadastro da empresa (crt, regIbsCbs, regIbsCbsDesde, sublimiteDesde, regApTribSN); data: AAAA-MM ou AAAA-MM-DD.
 * Devolve:
 * - codigo: "puro" | "hibrido" | "regular-sn" | "normal" | "mei"; opSimpNac: 1 não optante, 2 MEI, 3 ME/EPP (DPS);
 * - regAp: regApIBSCBSSN da ME/EPP (1 IBS e CBS no DAS; 2 CBS no DAS e IBS fora; 3 os dois fora), null nos outros;
 * - apuracao: valor usado pela prévia e pela conferência (1, 2, 3, "normal" ou "mei");
 * - regApTribSN: 1 ISS no DAS; 2 ISS fora do DAS (excesso de sublimite); excesso: true se o excesso já vale na data;
 * - ibsFora / cbsFora: true quando o tributo é apurado pelo regime regular, fora do DAS;
 * - pendencia: texto quando o cadastro não permite decidir (a emissão para), senão "".
 * Fundamentos: LC 214/2025, art. 41; LC 123/2006, art. 13, §§ 9º e 10 (opção por semestre) e art. 13-A (sublimite tira
 * ICMS, ISS e IBS do DAS; a CBS continua nele). Em 2026 as alíquotas de teste não valem para optantes do Simples
 * (LC 214, art. 348, III, c): a opção e a saída do IBS só têm efeito a partir de 01/2027.
 */
export function regimeDaEmpresa(emp, data) {
  const e = emp || {}, crt = Number(e.crt || 1), mes = String(data || "").slice(0, 7), INICIO = "2027-01";
  const r = { crt, codigo: "puro", opSimpNac: 3, regAp: 1, apuracao: 1, regApTribSN: Number(e.regApTribSN || 1), excesso: false, ibsFora: false, cbsFora: false, pendencia: "" };
  if (![1, 2, 3, 4].includes(crt)) r.pendencia = `Regime (CRT) "${e.crt}" inválido na Configuração.`;
  else if (crt === 3) Object.assign(r, { codigo: "normal", opSimpNac: 1, regAp: null, apuracao: "normal", ibsFora: true, cbsFora: true });
  else if (crt === 4) Object.assign(r, { codigo: "mei", opSimpNac: 2, regAp: null, apuracao: "mei" });
  else {
    const desde = String(e.regIbsCbsDesde || "").slice(0, 7), opcao = Number(e.regIbsCbs || 1);
    if ((opcao === 2 || opcao === 3) && mes >= INICIO && mes >= desde) r.regAp = opcao;
    if (crt === 2) {
      const sub = String(e.sublimiteDesde || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(sub)) r.pendencia = "Empresa com excesso de sublimite do Simples: informe em Configuração o mês em que o ISS e o IBS saíram do DAS (LC 123/2006, art. 13-A). O EmiteJá não presume essa data.";
      else if (mes >= sub) {
        r.excesso = true;
        if (r.regApTribSN === 1) r.regApTribSN = 2;
        if (mes >= INICIO && r.regAp === 1) r.regAp = 2;
      }
    }
    r.apuracao = r.regAp; r.codigo = { 1: "puro", 2: "hibrido", 3: "regular-sn" }[r.regAp];
    r.ibsFora = r.regAp > 1; r.cbsFora = r.regAp === 3;
  }
  // opSimpNac gravado à mão em cadastro antigo: só vale se concordar com o regime (CRT).
  if (!r.pendencia && e.opSimpNac && Number(e.opSimpNac) !== r.opSimpNac) r.pendencia = `O cadastro tem opSimpNac ${e.opSimpNac}, que não combina com o regime (CRT) ${crt}. Corrija o regime em Configuração.`;
  return r;
}

/**
 * NF-e de quem apura IBS (e CBS) fora do DAS: o EmiteJá ainda não monta o grupo IBS/CBS da NF-e. Devolve o motivo ou "".
 * Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I: obrigatório desde 03/08/2026 fora do Simples.
 */
export function faltaIbsCbsNaNfe(emp, data) {
  const r = regimeDaEmpresa(emp, data);
  if (r.pendencia && String(data).slice(0, 7) >= "2027-01") return r.pendencia;
  return r.ibsFora ? "Esta empresa apura IBS/CBS pelo regime regular, e o EmiteJá ainda não monta o grupo IBS/CBS da NF-e (obrigatório fora do Simples desde 03/08/2026: Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I). Emita esta NF-e por outro sistema." : "";
}
