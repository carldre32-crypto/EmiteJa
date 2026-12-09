// Cadastro do prestador (empresa) com origem e data por campo.
// Regras (plano v2, etapa 2):
// - Cada campo cadastral guarda de onde veio: digitado (manual), consulta pública do CNPJ/CEP (importação) ou
//   Cadastro Nacional (grupo emit de uma NFS-e autorizada), com a data e, quando houver, a nota de origem.
// - Campo digitado nunca é trocado sozinho. O Cadastro Nacional só SUGERE: campo vazio ou valor diferente viram
//   sugestão, que a pessoa aceita ou recusa. Fonte mais antiga que a do campo nunca é sugerida.
// - Só o grupo emit entra aqui, e só se o CNPJ for o da empresa: dados de tomador nunca entram no prestador.
// - Configuração antiga (sem origens) é lida como está: campo preenchido sem origem conta como digitado, sem data.
// Nada aqui muda o XML: a DPS continua lendo emp.fone, emp.email etc.

export const CAMPOS_PRESTADOR = ["razao", "fantasia", "ie", "im", "cep", "logradouro", "numero", "complemento", "bairro", "fone", "email"];
export const NOMES_CAMPOS = { razao: "Razão social", fantasia: "Nome fantasia", ie: "Inscrição estadual", im: "Inscrição municipal", cep: "CEP",
  logradouro: "Logradouro", numero: "Número", complemento: "Complemento", bairro: "Bairro", fone: "Telefone", email: "E-mail" };
export const ORIGENS = { manual: "Digitado", importacao: "Consulta pública", cadastro_nacional: "Cadastro Nacional", nota: "NFS-e autorizada" };
// Tomador (cliente da empresa): cadastro separado, em tomadores.json de cada empresa. Nunca se mistura com o prestador.
export const CAMPOS_TOMADOR = ["nome", "email", "fone", "cep", "logradouro", "numero", "complemento", "bairro", "cMun"];
export const NOMES_CAMPOS_TOMADOR = { nome: "Nome ou razão social", email: "E-mail", fone: "Telefone", cep: "CEP", logradouro: "Logradouro", numero: "Número",
  complemento: "Complemento", bairro: "Bairro", cMun: "Código IBGE do município" };

const SO_DIGITOS = new Set(["cep", "fone", "ie", "im", "cMun"]);
const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Forma de comparar: dígitos nos campos numéricos; nos outros, maiúsculas sem acento e espaços simples. */
export const normalizar = (campo, v) => {
  const s = String(v ?? "").trim();
  return SO_DIGITOS.has(campo) ? s.replace(/\D/g, "") : semAcento(s).toUpperCase().replace(/\s+/g, " ");
};
const vazio = (campo, v) => normalizar(campo, v) === "";
const docId = (v) => String(v || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
const quando = (d) => (d ? new Date(d).getTime() : NaN);

/** Origem de um campo, ou null se estiver vazio. Campo antigo sem registro: digitado, sem data. */
export function origemDe(emp, campo) {
  if (vazio(campo, emp?.[campo])) return null;
  return emp?.origens?.[campo] || { origem: "manual", em: null, legado: true };
}

/**
 * Valores que a tela mandou salvar. A tela também manda o que carregou (carregado): campo que a pessoa não mexeu
 * fica com o valor guardado agora (que pode ter mudado por outra tela ou por uma sugestão aceita).
 * Origem: "importacao" só quando a tela diz que o valor veio da consulta pública e a pessoa não mexeu depois;
 * Cadastro Nacional só pelo botão de aceitar sugestão (nunca vindo da tela); o resto é digitado.
 */
export function aplicarEdicao(guardado, enviado, { campos = CAMPOS_PRESTADOR, carregado = null, origensTela = {}, em = new Date().toISOString(), por = "" } = {}) {
  const valores = {}, origens = { ...(guardado.origens || {}) };
  for (const c of campos) {
    if (!(c in enviado)) continue;
    let novo = String(enviado[c] ?? "").trim();
    if (carregado && c in carregado && normalizar(c, novo) === normalizar(c, carregado[c])) novo = guardado[c] ?? "";
    valores[c] = novo;
    if (normalizar(c, novo) === normalizar(c, guardado[c])) continue;     // não mudou: origem fica
    if (vazio(c, novo)) { delete origens[c]; continue; }
    const t = origensTela[c];
    origens[c] = t && t.origem === "importacao"
      ? { origem: "importacao", fonte: String(t.fonte || "consulta pública").slice(0, 60), em, por }
      : { origem: "manual", em, por };
  }
  // sugestão que ficou igual ao valor salvo não precisa mais aparecer
  const sugestoes = (guardado.sugestoes || []).filter((s) => !(s.campo in valores) || normalizar(s.campo, valores[s.campo]) !== normalizar(s.campo, s.valor));
  return { valores, origens, sugestoes };
}

// ---------- Cadastro Nacional (grupo emit da NFS-e autorizada) ----------
const grupo = (xml, nome) => (String(xml || "").match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`)) || [])[1] || "";
const desfaz = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const tag = (xml, nome) => desfaz(grupo(xml, nome)).trim();

/** Dados do prestador que o Emissor Nacional pôs na NFS-e (grupo emit, vindo do Cadastro Nacional). */
export function dadosDoEmit(nfseXml) {
  const inf = grupo(nfseXml, "infNFSe"), emit = grupo(inf, "emit"), end = grupo(emit, "enderNac");
  if (!emit) return null;
  return {
    cnpj: docId(tag(emit, "CNPJ") || tag(emit, "CPF")),
    em: tag(inf, "dhProc") || null,
    nNFSe: tag(inf, "nNFSe") || null,
    valores: { razao: tag(emit, "xNome"), fantasia: tag(emit, "xFant"), im: tag(emit, "IM"), cep: tag(end, "CEP"), logradouro: tag(end, "xLgr"),
      numero: tag(end, "nro"), complemento: tag(end, "xCpl"), bairro: tag(end, "xBairro"), fone: tag(emit, "fone"), email: tag(emit, "email") },
  };
}

/**
 * Sugestões a partir de uma NFS-e autorizada. Devolve a lista nova de sugestões (a antiga com as novas).
 * Nada é gravado nos campos.
 */
export function sugerirDoEmit(emp, dados, { chave = null, tpAmb = null } = {}) {
  const lista = [...(emp.sugestoes || [])];
  if (!dados || !dados.cnpj || dados.cnpj !== docId(emp.cnpj)) return lista;   // outra pessoa (tomador, outra empresa): nunca
  const recusadas = emp.sugestoesRecusadas || [];
  for (const c of CAMPOS_PRESTADOR) {
    const valor = String(dados.valores?.[c] ?? "").trim();
    if (vazio(c, valor) || normalizar(c, valor) === normalizar(c, emp[c])) continue;
    const o = origemDe(emp, c);
    if (o && o.em && dados.em && quando(o.em) > quando(dados.em)) continue;     // fonte mais antiga não troca mais nova
    if (recusadas.some((r) => r.campo === c && r.valor === normalizar(c, valor))) continue;
    const i = lista.findIndex((s) => s.campo === c);
    if (i >= 0 && lista[i].em && dados.em && quando(lista[i].em) > quando(dados.em)) continue;   // já há sugestão mais nova
    const s = { campo: c, valor, atual: String(emp[c] ?? ""), tipo: vazio(c, emp[c]) ? "vazio" : "conflito", origem: "cadastro_nacional",
      em: dados.em, nota: { chave, nNFSe: dados.nNFSe, tpAmb } };
    if (i >= 0) lista[i] = s; else lista.push(s);
  }
  return lista;
}

const falha = (m) => { const e = new Error(m); e.usuario = true; throw e; };
function acharSugestao(emp, campo, valor) {
  const s = (emp.sugestoes || []).find((x) => x.campo === campo && x.valor === valor);
  if (!s) falha("Essa sugestão não existe mais. Atualize a tela.");
  return s;
}

/** Aceita a sugestão: o campo passa a ter o valor do Cadastro Nacional, com a nota e a data de origem. */
export function aceitarSugestao(emp, campo, valor, { agora = new Date(), por = "" } = {}) {
  const s = acharSugestao(emp, campo, valor);
  if (normalizar(campo, emp[campo]) !== normalizar(campo, s.atual)) falha("O campo mudou depois da sugestão. Confira o valor atual antes de trocar.");
  return {
    [campo]: s.valor,
    origens: { ...(emp.origens || {}), [campo]: { origem: "cadastro_nacional", em: s.em, nota: s.nota, aceitoEm: agora.toISOString(), aceitoPor: por } },
    sugestoes: (emp.sugestoes || []).filter((x) => x !== s),
  };
}

/** Recusa: mantém o valor atual e não sugere de novo o mesmo valor para esse campo. */
export function recusarSugestao(emp, campo, valor, { agora = new Date(), por = "" } = {}) {
  const s = acharSugestao(emp, campo, valor);
  return {
    sugestoes: (emp.sugestoes || []).filter((x) => x !== s),
    sugestoesRecusadas: [...(emp.sugestoesRecusadas || []), { campo, valor: normalizar(campo, s.valor), em: agora.toISOString(), por }].slice(-200),
  };
}

/** Visão para a tela: origem de cada campo e as sugestões pendentes. */
export function cadastroParaTela(emp, { campos = CAMPOS_PRESTADOR, nomes = NOMES_CAMPOS } = {}) {
  const origens = {};
  for (const c of campos) origens[c] = origemDe(emp, c);
  return { origens, sugestoes: (emp.sugestoes || []).map((s) => ({ ...s, nome: nomes[s.campo] })) };
}

// ---------- tomadores ----------
/**
 * Dados de tomador vindos de uma NFS-e autorizada (o que foi na nota). Regras:
 * - tomador novo: criado com esses dados, origem "NFS-e autorizada" com a nota e a data;
 * - campo vazio no cadastro: preenchido com a mesma origem;
 * - campo preenchido e diferente: vira sugestão (nada é trocado sozinho), exceto se a nota for mais antiga que o dado
 *   do cadastro ou o mesmo valor já tiver sido recusado.
 * Devolve o registro novo (não altera o recebido).
 */
export function tomadorDaNota(atual, t, { em, nota = null } = {}) {
  const doc = docId(t.doc);
  const r = atual ? JSON.parse(JSON.stringify(atual)) : { doc };
  r.origens = { ...(r.origens || {}) }; r.sugestoes = [...(r.sugestoes || [])];
  const recusadas = r.sugestoesRecusadas || [];
  for (const c of CAMPOS_TOMADOR) {
    const valor = String(t[c] ?? "").trim();
    if (vazio(c, valor) || normalizar(c, valor) === normalizar(c, r[c])) continue;
    if (vazio(c, r[c])) { r[c] = valor; r.origens[c] = { origem: "nota", em, nota }; r.sugestoes = r.sugestoes.filter((s) => s.campo !== c); continue; }
    const o = origemDe(r, c);
    if (o && o.em && em && quando(o.em) > quando(em)) continue;
    if (recusadas.some((x) => x.campo === c && x.valor === normalizar(c, valor))) continue;
    const i = r.sugestoes.findIndex((s) => s.campo === c);
    if (i >= 0 && r.sugestoes[i].em && em && quando(r.sugestoes[i].em) > quando(em)) continue;
    const s = { campo: c, valor, atual: String(r[c] ?? ""), tipo: "conflito", origem: "nota", em, nota };
    if (i >= 0) r.sugestoes[i] = s; else r.sugestoes.push(s);
  }
  return r;
}

/** Aceitar sugestão do tomador: mesma regra do prestador, com a origem da sugestão (nota ou consulta pública). */
export function aceitarSugestaoTomador(r, campo, valor, { agora = new Date(), por = "" } = {}) {
  const s = acharSugestao(r, campo, valor);
  if (normalizar(campo, r[campo]) !== normalizar(campo, s.atual)) falha("O campo mudou depois da sugestão. Confira o valor atual antes de trocar.");
  return {
    [campo]: s.valor,
    origens: { ...(r.origens || {}), [campo]: { origem: s.origem, em: s.em, ...(s.nota ? { nota: s.nota } : {}), ...(s.fonte ? { fonte: s.fonte } : {}), aceitoEm: agora.toISOString(), aceitoPor: por } },
    sugestoes: (r.sugestoes || []).filter((x) => x !== s),
  };
}
