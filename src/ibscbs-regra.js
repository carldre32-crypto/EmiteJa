// Regras de IBS/CBS na emissão de NFS-e: quando o grupo IBSCBS é obrigatório e se o grupo enviado está completo.
// Aplicadas no servidor, antes de reservar número, para emissão avulsa, cópia e lote (todas passam por /api/nfse/emitir).
//
// O que NÃO faz: não escolhe nem troca a classificação (CST, cClassTrib, cIndOp); não calcula o imposto que vai na
// DPS (quem calcula é o Sistema Nacional); não mexe nos dados da nota. Só diz "pode", "pode com confirmação" ou "não pode".
import crypto from "node:crypto";
import DADOS from "./lc214-dados.json";
import { CRONOGRAMA } from "./ibscbs-cronograma.js";
import { agoraBelem } from "./nfe.js";

// Tabelas oficiais usadas nas conferências (src/lc214-dados.json, gerado por scripts/gerar-lc214.mjs a partir do pacote
// @sinete/ibs-cbs-dados 2026.9.3, que fixa cada fonte por sha256). Trocar a versão = rodar o script de novo.
export const TABELAS = {
  cstECClassTrib: "IT 2025.002 v1.60 (22/06/2026), Tabela de Classificação Tributária do IBS e da CBS, Portal Nacional da NF-e (sha256 1448cb63…4fd664654)",
  nbs: "Calculadora de Tributos da RFB, módulo offline V0059 (30/09/2026), tabela NBS x cClassTrib da NFS-e (sha256 do banco baa898c4…136f95d66570869ba3d132894f9c)",
  geradoEm: DADOS.geradoEm,
  leiaute: "DPS 1.02, XSD oficial de 08/12/2026: grupo IBSCBS e cIndOp opcionais no esquema; cIndOp com 6 dígitos ([0-9]{6})",
};

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const dataBr = (iso) => iso.split("-").reverse().join("/");

/** Categoria do contribuinte para o cronograma: "mei", "simples" (ME/EPP) ou "normal". */
export function categoriaDaEmpresa(emp = {}) {
  const op = Number(emp.opSimpNac || ({ 1: 3, 2: 3, 4: 2, 3: 1 })[Number(emp.crt || 1)]);
  return op === 2 ? "mei" : op === 3 ? "simples" : "normal";
}

/** Subitem da lista da LC 116 a partir do código de tributação nacional (6 dígitos: item, subitem, desdobro). Ex.: 171901 -> "17.19". */
export const subitemLc116 = (cTribNac) => { const c = dig(cTribNac); return c.length === 6 ? `${Number(c.slice(0, 2))}.${c.slice(2, 4)}` : ""; };

/**
 * Desde quando o grupo IBS/CBS é obrigatório para esta empresa e este serviço, pelo cronograma oficial.
 * Código de tributação nacional (cTribNac, Anexo B da NFS-e): itens 01 a 40 = lista da LC 116; item 99 = serviços sem
 * ISSQN e ICMS (alíneas e a h). Código ausente, com tamanho errado, item ou subitem 00, ou item fora de 01-40 e 99:
 * indeterminado, sem data (quem chama não decide a obrigatoriedade sozinho).
 * shortcut: o EmiteJá não tem o Anexo B inteiro, então um subitem inexistente dentro dos itens 01-40 (ex.: 171999) passa
 *   como lista da LC 116 e o Emissor Nacional é quem recusa; carregar o Anexo B oficial quando o Carlos trouxer o arquivo.
 * Devolve { desde: "AAAA-MM-DD" | null, regra, fonte, indeterminado?: texto }.
 */
export function inicioObrigatoriedade({ categoria, cTribNac, plataformaDigital = false }) {
  const c = dig(cTribNac);
  const item = Number(c.slice(0, 2)), sub = Number(c.slice(2, 4)), desd = Number(c.slice(4, 6));
  const valido = /^\d{6}$/.test(String(cTribNac ?? "").trim()) && sub > 0 && desd > 0 && ((item >= 1 && item <= 40) || item === 99);
  if (!valido) {
    const motivo = !c ? "a nota está sem código de tributação nacional" : `o código de tributação nacional "${String(cTribNac).trim()}" não é um código válido da lista nacional (6 dígitos, item 01 a 40 ou 99)`;
    return { desde: null, regra: "", fonte: CRONOGRAMA.fonte, indeterminado: `Não dá para saber se o IBS/CBS é obrigatório: ${motivo}. Corrija o código do serviço antes de emitir.` };
  }
  const subitem = subitemLc116(c), daLista = item <= 40;
  const r = CRONOGRAMA.regras.find((x) => x.categorias.includes(categoria) && (
    x.plataforma ? plataformaDigital : x.subitens ? x.subitens.includes(subitem) : x.listaLc116 ? daLista : true));
  return { desde: r.desde, regra: r.texto, fonte: CRONOGRAMA.fonte };
}

/**
 * De onde vem a classificação da nota. A da própria nota (substituição) manda sempre que existir, mesmo vazia ou
 * incompleta: nunca é trocada em silêncio pela da Configuração. Sem classificação na nota, vale a da Configuração.
 * Devolve { origem: "nota" | "empresa", campos: { cst, cClassTrib, cIndOp } (só dígitos) }.
 */
export function origemDaClassificacao(emp = {}, d = {}) {
  const daNota = d.ibsCbs && typeof d.ibsCbs === "object";
  const f = daNota ? d.ibsCbs : { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp };
  // Campo com letras ou símbolos (ex.: "10030A1") não vira número em silêncio: é marcado para a conferência recusar.
  const sujos = ["cst", "cClassTrib", "cIndOp"].filter((k) => f[k] != null && String(f[k]).trim() !== "" && !/^\d+$/.test(String(f[k]).trim()));
  return { origem: daNota ? "nota" : "empresa", campos: { cst: dig(f.cst), cClassTrib: dig(f.cClassTrib), cIndOp: dig(f.cIndOp) }, sujos };
}

/** Classificação que a DPS vai levar (mesma regra de montarDps), ou null se não for grupo completo. */
export function classificacaoEnviada(emp = {}, d = {}) {
  const { campos } = origemDaClassificacao(emp, d);
  return campos.cst.length === 3 && campos.cClassTrib.length === 6 ? campos : null;
}

/** Campos de IBS/CBS preenchidos pela metade (na nota ou na Configuração): nunca seguem. */
function preenchidoPelaMetade(emp, d) {
  const { campos: f } = origemDaClassificacao(emp, d);
  return (f.cst || f.cClassTrib || f.cIndOp) && !(f.cst.length === 3 && f.cClassTrib.length === 6);
}

/**
 * Confere o grupo IBS/CBS que vai na DPS. Devolve a lista de problemas (vazia = ok).
 * Cada item diz o que está errado em português simples; qualquer item impede a emissão.
 */
export function problemasDoGrupo(rt, { cNBS, competencia }) {
  const p = [];
  const tab = DADOS.classTrib[rt.cClassTrib];
  if (!DADOS.cst[rt.cst]) p.push(`O CST ${rt.cst} não existe na tabela oficial de CST do IBS/CBS.`);
  if (!tab) p.push(`O cClassTrib ${rt.cClassTrib} não existe na tabela oficial de classificação tributária.`);
  else {
    if (tab.cst !== rt.cst) p.push(`O cClassTrib ${rt.cClassTrib} pertence ao CST ${tab.cst}, mas a nota está com CST ${rt.cst}.`);
    if (tab.nfse === false) p.push(`Pela tabela oficial, o cClassTrib ${rt.cClassTrib} não pode ser usado em NFS-e.`);
  }
  const nbs = dig(cNBS);
  if (nbs.length !== 9) p.push("Com o grupo IBS/CBS, o código NBS do serviço (9 dígitos) é obrigatório (regra E0322 do Emissor Nacional).");
  else if (tab) {
    const lista = DADOS.nbs[nbs];
    if (!lista) p.push(`O NBS ${nbs} não está na tabela oficial de classificação por NBS: não dá para conferir se o cClassTrib ${rt.cClassTrib} vale para este serviço.`);
    else if (!lista.includes(rt.cClassTrib)) p.push(`Pela tabela oficial, o NBS ${nbs} só admite cClassTrib ${lista.join(", ")}; a nota está com ${rt.cClassTrib}.`);
  }
  if (rt.cIndOp && !/^[0-9]{6}$/.test(rt.cIndOp)) p.push(`O indicador da operação (cIndOp) precisa ter 6 dígitos; está "${rt.cIndOp}".`);
  if (String(competencia || "").slice(0, 7) < "2026-01") p.push("O grupo IBS/CBS só vale para competência a partir de 01/2026 (regra E0850 do Emissor Nacional).");
  return p;
}

/**
 * Decisão da emissão quanto ao IBS/CBS. emp: Configuração da empresa; d: dados da nota (com competencia AAAA-MM-DD).
 * Devolve { situacao, mensagens: [texto], pendencias: [código], obrigatorioDesde, regra, origem, divergeDaConfiguracao }.
 * - "bloquear": grupo obrigatório ausente, grupo pela metade ou com erro, ou obrigatoriedade indeterminada (código do
 *   serviço ausente ou inválido, sem grupo completo). Não emite de jeito nenhum.
 * - "confirmar": só emite com a confirmação explícita desta nota (chaveConfirmacao). pendencias: "sem-ibscbs" (grupo
 *   ausente onde ainda não é obrigatório) e/ou "sem-cindop" (grupo sem indicador da operação: o XSD 1.02 aceita, mas o
 *   EmiteJá não o dá por válido sozinho).
 * - "ok": grupo completo e conferido.
 */
export function decidirIbsCbs(emp = {}, d = {}) {
  const categoria = categoriaDaEmpresa(emp);
  const comp = String(d.competencia || agoraBelem().data).slice(0, 10); // sem competência, a DPS usa a data de hoje (montarDps)
  const { desde, regra, fonte, indeterminado } = inicioObrigatoriedade({ categoria, cTribNac: d.cTribNac || emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  const { origem, campos, sujos } = origemDaClassificacao(emp, d);
  const daEmpresa = origemDaClassificacao(emp, {}).campos;
  const divergeDaConfiguracao = origem === "nota" && (campos.cst !== daEmpresa.cst || campos.cClassTrib !== daEmpresa.cClassTrib || campos.cIndOp !== daEmpresa.cIndOp);
  const base = { obrigatorioDesde: desde, regra, fonte, categoria, origem, divergeDaConfiguracao, pendencias: [] };
  if (sujos.length)
    return { ...base, situacao: "bloquear", mensagens: [`IBS/CBS com caracteres que não são números ${origem === "nota" ? "nesta nota" : "na Configuração"}: ${sujos.join(", ")}. Corrija antes de emitir.`] };
  if (preenchidoPelaMetade(emp, d))
    return { ...base, situacao: "bloquear", mensagens: [`IBS/CBS preenchido pela metade ${origem === "nota" ? "nesta nota (a classificação da nota não é trocada pela da Configuração)" : "na Configuração"}: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Complete ou apague os dois.`] };
  const rt = classificacaoEnviada(emp, d);
  if (rt) {
    const p = problemasDoGrupo(rt, { cNBS: d.cNBS || emp.cNBS, competencia: comp });
    if (p.length) return { ...base, situacao: "bloquear", mensagens: p };
    if (!rt.cIndOp) return { ...base, situacao: "confirmar", pendencias: ["sem-cindop"],
      mensagens: [`O grupo IBS/CBS vai sem o indicador da operação (cIndOp). O leiaute 1.02 aceita, mas sem ele o governo deduz sozinho o local de incidência do IBS. Confira com o contador.`] };
    return { ...base, situacao: "ok", mensagens: [] };
  }
  if (indeterminado) return { ...base, situacao: "bloquear", mensagens: [indeterminado] };
  if (origem === "nota" && (daEmpresa.cst || daEmpresa.cClassTrib))
    return { ...base, situacao: "bloquear", mensagens: ["Esta nota está sem classificação IBS/CBS, mas a Configuração tem uma. O EmiteJá não escolhe entre as duas: preencha a classificação na nota ou emita sem ela por uma nota nova."] };
  if (comp >= desde)
    return { ...base, situacao: "bloquear", mensagens: [`A partir de ${dataBr(desde)} o grupo IBS/CBS é obrigatório nesta NFS-e (${regra}; ${fonte}). Preencha CST, cClassTrib e indicador da operação em Configuração antes de emitir.`] };
  return { ...base, situacao: "confirmar", pendencias: ["sem-ibscbs"], mensagens: [`Esta nota vai sair SEM o grupo IBS/CBS. Na competência ${comp.slice(5, 7)}/${comp.slice(0, 4)} ele ainda não é obrigatório para esta empresa e este serviço (obrigatório para fatos geradores a partir de ${dataBr(desde)}). Nota autorizada não quer dizer imposto em ordem: confira com o contador.`] };
}

/**
 * Chave da confirmação de UMA nota: muda se mudar qualquer dado da nota, a classificação da Configuração, o regime,
 * o código do serviço, a empresa ou o ambiente. A confirmação de uma nota não vale para outra nem para a mesma nota
 * depois de alterada.
 */
export function chaveConfirmacao(emp = {}, d = {}, tpAmb) {
  const ordenar = (v) => (Array.isArray(v) ? v.map(ordenar) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar(v[k])])) : v);
  const emp1 = { cnpj: dig(emp.cnpj), crt: emp.crt, opSimpNac: emp.opSimpNac, cTribNac: emp.cTribNac, cNBS: emp.cNBS, cstIbsCbs: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp, plataformaDigital: emp.plataformaDigital === true };
  return crypto.createHash("sha256").update(JSON.stringify(ordenar({ emp: emp1, d, tpAmb: Number(tpAmb) }))).digest("hex").slice(0, 32);
}

/**
 * Avisos de Configuração incompleta para NFS-e, só do que se aplica à empresa. Nada de NF-e nem de retenções aqui.
 * Devolve [{ campo, nivel: "aviso" | "bloqueio", texto }]. "bloqueio" = a emissão vai parar por causa disso.
 * hoje: AAAA-MM-DD (para dizer se o IBS/CBS já é obrigatório).
 */
export function avisosConfiguracao(emp = {}, hoje = agoraBelem().data) {
  const a = [];
  const av = (campo, texto) => a.push({ campo, nivel: "aviso", texto });
  if (!dig(emp.fone)) av("fone", "Sem telefone: o campo sai em branco no quadro do prestador da NFS-e.");
  if (!String(emp.email || "").trim()) av("email", "Sem e-mail: o campo sai em branco no quadro do prestador da NFS-e.");
  if (dig(emp.cTribNac).length !== 6) av("cTribNac", "Sem código de tributação nacional: ele terá de vir da nota copiada ou ser digitado em cada nota.");
  if (!dig(emp.cTribMun)) av("cTribMun", "Sem código municipal: a nota mostra o nome nacional do serviço, e não o usado pela prefeitura (se a nota copiada não trouxer o código).");
  const categoria = categoriaDaEmpresa(emp);
  const { desde, regra, indeterminado } = inicioObrigatoriedade({ categoria, cTribNac: emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  if (preenchidoPelaMetade(emp, {})) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: "IBS/CBS preenchido pela metade: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Enquanto estiver assim, nenhuma NFS-e sai." });
  else {
    const rt = classificacaoEnviada(emp, {});
    if (rt) {
      for (const t of problemasDoGrupo(rt, { cNBS: emp.cNBS, competencia: hoje })) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: t });
      if (!rt.cIndOp) av("cIndOp", "Sem indicador da operação (cIndOp): cada NFS-e pede confirmação antes de sair, e o governo deduz sozinho o local de incidência do IBS.");
    } else if (indeterminado) av("ibsCbs", "Sem CST e cClassTrib do IBS/CBS e sem código nacional válido: a obrigatoriedade é decidida em cada nota, pelo código do serviço dela. Nota sem código válido não sai.");
    else if (hoje >= desde) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: `Sem CST e cClassTrib do IBS/CBS: obrigatórios desde ${dataBr(desde)} (${regra}). Enquanto faltar, a emissão fica bloqueada.` });
    else av("ibsCbs", `Sem CST e cClassTrib do IBS/CBS: até ${dataBr(desde)} a nota pode sair sem o grupo, com confirmação a cada emissão. Para fatos geradores a partir de ${dataBr(desde)} (${regra}), a emissão será bloqueada.`);
  }
  return a;
}
