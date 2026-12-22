// Cópia personalizada de NFS-e (plano v2, etapa 4).
// A pessoa escolhe os grupos de campos que vão da nota antiga para a nova. Regras fixas:
// - competência: NUNCA copiada; é a informada para a nova operação (obrigatória);
// - classificação IBS/CBS (CST, cClassTrib, cIndOp): NUNCA copiada; a nova nota usa a da configuração atual da empresa
//   (mesma regra da emissão). Se a antiga tinha outra, sai um aviso;
// - tomador: quando escolhido, vem do cadastro atual de tomadores desta empresa, não da nota antiga;
// - retenção, alíquota e códigos: copiados como estavam, só se escolhidos; nenhum cálculo ou dedução fiscal aqui;
// - a nota original não é alterada: tudo é feito sobre uma cópia dos dados.
// O resultado é só o formulário da nova nota; a emissão é uma operação nova (número novo, histórico próprio).

export const GRUPOS_COPIA = [
  { id: "descricao", nome: "Descrição do serviço", campos: ["descricao"] },
  { id: "valor", nome: "Valor", campos: ["valor"] },
  { id: "observacoes", nome: "Informações complementares", campos: ["observacoes"] },
  { id: "iss", nome: "Retenção e alíquota do ISS", campos: ["retencao", "aliquota"] },
  { id: "codigos", nome: "Códigos do serviço (nacional, municipal e NBS)", campos: ["cTribNac", "cTribMun", "cNBS"] },
  { id: "local", nome: "Local da prestação", campos: ["cLocPrestacao"] },
  { id: "tomador", nome: "Tomador (do cadastro atual)", campos: ["toma"] },
];
export const NUNCA_COPIADOS = ["Competência (vem da nova operação)", "Classificação IBS/CBS: CST, cClassTrib e indicador da operação (vem da configuração atual da empresa)"];
const CAMPOS_TOMA = ["nome", "email", "fone", "cep", "logradouro", "numero", "complemento", "bairro", "cMun"];
const dig = (v) => String(v ?? "").replace(/\D/g, "");
const docId = (v) => String(v || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
const vazio = (v) => v === undefined || v === null || String(v).trim() === "";
const falha = (m) => { const e = new Error(m); e.usuario = true; throw e; };

/** Data AAAA-MM-DD que existe no calendário (rejeita 2026-13-45, 2026-02-30 etc.), entre 2000 e 2099. */
export function competenciaValida(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? ""));
  if (!m) return false;
  const [a, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (a < 2000 || a > 2099) return false;
  const d = new Date(Date.UTC(a, mes - 1, dia));
  return d.getUTCFullYear() === a && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}
export const MSG_COMPETENCIA = "Informe uma competência válida para a nova nota (a da nova operação), como 15/11/2026.";

/**
 * Monta os dados da nova NFS-e a partir dos dados da nota antiga.
 * @param {object} origem dados da nota antiga (formato do formulário). Não é alterado.
 * @param {object} o grupos (ids escolhidos), competencia (AAAA-MM-DD da nova operação), tomadorCadastro (registro do
 *   cadastro de tomadores com o mesmo CPF/CNPJ, ou null), emp (configuração atual da empresa).
 */
export function montarCopia(origem, { grupos = [], competencia, tomadorCadastro = null, emp = {} } = {}) {
  if (!competenciaValida(competencia)) falha(MSG_COMPETENCIA);
  const escolhidos = new Set(grupos.filter((g) => GRUPOS_COPIA.some((x) => x.id === g)));
  const o = JSON.parse(JSON.stringify(origem || {}));
  const dados = { competencia }, avisos = [];
  for (const g of GRUPOS_COPIA) {
    if (!escolhidos.has(g.id) || g.id === "tomador") continue;
    for (const c of g.campos) if (!vazio(o[c])) dados[c] = o[c];
  }

  // Tomador: do cadastro atual. Sem cadastro, os dados da nota antiga só entram com aviso para conferir.
  let tomadorForaDoCadastro = false, camposVazios = [];
  const docOrig = docId(o.toma?.doc);
  if (escolhidos.has("tomador")) {
    if (tomadorCadastro && docId(tomadorCadastro.doc) === docOrig && docOrig) {
      // só o que está no cadastro atual; campo vazio no cadastro fica vazio (nunca completado com o valor antigo)
      dados.toma = { doc: docOrig };
      for (const c of CAMPOS_TOMA) if (!vazio(tomadorCadastro[c])) dados.toma[c] = tomadorCadastro[c];
      const vazios = CAMPOS_TOMA.filter((c) => vazio(tomadorCadastro[c]) && !vazio(o.toma?.[c]));
      const mudou = CAMPOS_TOMA.filter((c) => !vazio(o.toma?.[c]) && !vazio(tomadorCadastro[c]) && String(o.toma[c]).trim().toUpperCase() !== String(tomadorCadastro[c]).trim().toUpperCase());
      if (mudou.length) avisos.push(`Tomador com os dados do cadastro atual, diferentes da nota antiga em: ${mudou.map((c) => NOMES_TOMA[c]).join(", ")}.`);
      if (vazios.length) avisos.push(`Ficam vazios (estão vazios no cadastro atual do tomador; a nota antiga tinha): ${vazios.map((c) => NOMES_TOMA[c]).join(", ")}. Confira antes de emitir.`);
      camposVazios = vazios;
    } else if (docOrig) {
      tomadorForaDoCadastro = true;
      dados.toma = { doc: docOrig };
      for (const c of CAMPOS_TOMA) if (!vazio(o.toma?.[c])) dados.toma[c] = o.toma[c];
      avisos.push("Este tomador não está no cadastro desta empresa: os dados vieram da nota antiga. Confira antes de emitir.");
    }
  }

  // Código copiado que difere da Configuração: a nota nova usa o da nota antiga (o da nota manda), e a pessoa é avisada.
  const NOMES_COD = { cTribNac: "código de tributação nacional", cTribMun: "código municipal", cNBS: "NBS" };
  for (const c of ["cTribNac", "cTribMun", "cNBS"])
    if (!vazio(dados[c]) && !vazio(emp[c]) && dig(dados[c]) !== dig(emp[c]))
      avisos.push(`O ${NOMES_COD[c]} da nota antiga (${dig(dados[c])}) é diferente do da Configuração (${dig(emp[c])}). A nota nova usa o da nota antiga; para usar o da Configuração, desmarque "Códigos do serviço".`);
  // Avisos sobre o que não foi copiado e era diferente do padrão (informação; nada é decidido aqui).
  if (!escolhidos.has("iss") && Number(o.retencao) === 2) avisos.push("A nota antiga tinha ISS retido pelo cliente. A retenção não foi copiada: confira.");
  const rtAntigo = o.ibsCbs && o.ibsCbs.cst ? o.ibsCbs : null;
  const rtAtual = emp.cstIbsCbs && emp.cClassTrib ? { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp } : null;
  const txt = (r) => `CST ${dig(r.cst)}, cClassTrib ${dig(r.cClassTrib)}${dig(r.cIndOp) ? `, indicador ${dig(r.cIndOp)}` : ""}`;
  if (rtAntigo && (!rtAtual || txt(rtAntigo) !== txt(rtAtual)))
    avisos.push(`A nota antiga usou ${txt(rtAntigo)}. A nova usa a classificação atual da empresa: ${rtAtual ? txt(rtAtual) : "nenhuma (sai sem o grupo IBS/CBS)"}.`);

  const copiado = GRUPOS_COPIA.filter((g) => escolhidos.has(g.id) && (g.id !== "tomador" || dados.toma)).map((g) => g.nome);
  const naoCopiado = GRUPOS_COPIA.filter((g) => !copiado.includes(g.nome)).map((g) => g.nome);
  return { dados, copiado, naoCopiado, nuncaCopiado: NUNCA_COPIADOS, avisos, tomadorForaDoCadastro, camposVazios };
}
const NOMES_TOMA = { nome: "nome", email: "e-mail", fone: "telefone", cep: "CEP", logradouro: "logradouro", numero: "número", complemento: "complemento", bairro: "bairro", cMun: "código IBGE" };
