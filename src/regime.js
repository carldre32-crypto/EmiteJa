// Regime tributário da empresa na data da operação: a ÚNICA regra usada pela DPS, NF-e, prévia, conferência e tela
// (o servidor manda esta mesma função para a página; por isso ela não pode usar nada de fora dela).
/**
 * emp: cadastro da empresa (crt, regIbsCbs, regIbsCbsDesde, sublimiteDesde, regApTribSN, aConfirmar); data: AAAA-MM ou AAAA-MM-DD.
 * Nada é presumido: sem CRT, ou sem a opção do IBS/CBS na ME/EPP, volta pendencia e os campos que dependem dela ficam vazios.
 * aConfirmar (src/store.js): campos de cadastro antigo que o programa pode ter preenchido sozinho; valem como não informados.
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
  const e = emp || {}, mes = String(data || "").slice(0, 7), INICIO = "2027-01", antigo = (k) => (e.aConfirmar || []).includes(k);
  const crt = antigo("crt") ? 0 : Number(e.crt || 0), opcao = antigo("regIbsCbs") ? 0 : Number(e.regIbsCbs || 0);
  const r = { crt, codigo: "", opSimpNac: null, regAp: null, apuracao: null, regApTribSN: Number(e.regApTribSN || 1), excesso: false, ibsFora: false, cbsFora: false, pendencia: "" };
  if (antigo("crt")) r.pendencia = "O regime (CRT) desta empresa veio de uma versão antiga do EmiteJá, que o preenchia sozinha. Confirme o regime em Configuração.";
  else if (!crt && !e.crt) r.pendencia = "Falta informar o regime tributário (CRT) desta empresa em Configuração. O EmiteJá não presume o regime.";
  else if (![1, 2, 3, 4].includes(crt)) r.pendencia = `Regime (CRT) "${e.crt}" inválido na Configuração.`;
  else if (crt === 3) Object.assign(r, { codigo: "normal", opSimpNac: 1, apuracao: "normal", ibsFora: true, cbsFora: true });
  else if (crt === 4) Object.assign(r, { codigo: "mei", opSimpNac: 2, apuracao: "mei" });
  else {
    r.opSimpNac = 3;
    if (antigo("regIbsCbs")) r.pendencia = "O regime do IBS/CBS desta empresa veio de uma versão antiga do EmiteJá, que marcava Simples puro sozinha. Confirme a opção em Configuração (Reforma tributária).";
    else if (![1, 2, 3].includes(opcao)) r.pendencia = "Falta informar como esta empresa do Simples paga o IBS e a CBS (Simples puro, híbrido ou regular), em Configuração (Reforma tributária). O EmiteJá não presume o Simples puro.";
    const desde = String(e.regIbsCbsDesde || "").slice(0, 7);
    let regAp = opcao > 1 && mes >= INICIO && mes >= desde ? opcao : 1;
    if (crt === 2) {
      const sub = String(e.sublimiteDesde || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(sub)) r.pendencia ||= "Empresa com excesso de sublimite do Simples: informe em Configuração o mês em que o ISS e o IBS saíram do DAS (LC 123/2006, art. 13-A). O EmiteJá não presume essa data.";
      else if (mes >= sub) {
        r.excesso = true;
        if (r.regApTribSN === 1) r.regApTribSN = 2;
        if (mes >= INICIO && regAp === 1) regAp = 2;
      }
    }
    if (!r.pendencia) Object.assign(r, { regAp, apuracao: regAp, codigo: { 1: "puro", 2: "hibrido", 3: "regular-sn" }[regAp], ibsFora: regAp > 1, cbsFora: regAp === 3 });
  }
  // opSimpNac gravado à mão em cadastro antigo: só vale se concordar com o regime (CRT).
  if (!r.pendencia && e.opSimpNac && Number(e.opSimpNac) !== r.opSimpNac) r.pendencia = `O cadastro tem opSimpNac ${e.opSimpNac}, que não combina com o regime (CRT) ${crt}. Corrija o regime em Configuração.`;
  return r;
}

/**
 * O EmiteJá ainda não monta o grupo IBS/CBS da NF-e. Devolve o motivo de a NF-e não poder sair em produção na data, ou "".
 * NF-e (Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I): fora do Simples, desde 03/08/2026. Simples Nacional e MEI: 01/03/2027 (§ 1º, II, na
 * redação do Ato Conjunto 7/2026). Simples com o IBS fora do DAS (híbrido, regular, excesso de sublimite) já para em 01/01/2027, por segurança.
 * Pendência só da opção do IBS/CBS não para a NF-e antes de 2027, porque a nota não leva esse dado (o CRT montarNFe confere sempre).
 */
const NFE_SIMPLES = "2027-03-01", ATO_NFE_SIMPLES = "Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I e § 1º, II, na redação do Ato Conjunto 7/2026";
export function faltaIbsCbsNaNfe(emp, data) {
  const r = regimeDaEmpresa(emp, data), dia = String(data).slice(0, 10);
  if (r.pendencia && (!r.opSimpNac || dia >= "2027-01-01")) return r.pendencia;
  const fim = "Emita esta NF-e por outro sistema; no EmiteJá só o ambiente de teste continua disponível.";
  if (r.codigo === "normal") return `Esta empresa apura IBS/CBS pelo regime regular, e o EmiteJá ainda não monta o grupo IBS/CBS da NF-e (obrigatório fora do Simples desde 03/08/2026: Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I). ${fim}`;
  if (r.ibsFora) return `${r.regAp === 3 ? "Esta empresa do Simples paga o IBS e a CBS pelo regime regular" : r.excesso ? "Esta empresa passou do sublimite do Simples e paga o IBS fora do DAS" : "Esta empresa do Simples é híbrida e paga o IBS fora do DAS"}, e o EmiteJá ainda não monta o grupo IBS/CBS da NF-e. Para o Simples ele é obrigatório a partir de 01/03/2027 (${ATO_NFE_SIMPLES}); com imposto fora do DAS, o EmiteJá bloqueia a produção desde 01/01/2027, por segurança. ${fim}`;
  if (r.codigo && dia >= NFE_SIMPLES) return `O grupo IBS/CBS da NF-e é obrigatório para ${r.codigo === "mei" ? "o MEI, optante do Simples Nacional," : "o Simples Nacional"} desde 01/03/2027 (${ATO_NFE_SIMPLES}), e o EmiteJá ainda não monta esse grupo. ${fim}`;
  return "";
}

/** Simples e MEI, enquanto a NF-e ainda sai: desde quando ela vai parar em produção. "" se não se aplica ou se já está parada. */
export function avisoIbsCbsNaNfe(emp, data) {
  const r = regimeDaEmpresa(emp, data);
  if (r.pendencia || faltaIbsCbsNaNfe(emp, data)) return "";
  const para = ["2027-01-01", "2027-02-01", NFE_SIMPLES].find((d) => faltaIbsCbsNaNfe(emp, d));
  return `A partir de 01/03/2027 a NF-e ${r.codigo === "mei" ? "do MEI" : "do Simples Nacional"} precisa do grupo IBS/CBS (${ATO_NFE_SIMPLES}), que o EmiteJá ainda não monta. Sem isso pronto, a NF-e desta empresa será bloqueada em produção em ${para.split("-").reverse().join("/")}.`;
}
