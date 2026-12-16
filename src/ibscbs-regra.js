// Regras de IBS/CBS na emissão de NFS-e: quando o grupo IBSCBS é obrigatório e se o grupo enviado está completo.
// Aplicadas no servidor, antes de reservar número, para emissão avulsa, cópia e lote (todas passam por /api/nfse/emitir).
//
// O que NÃO faz: não escolhe nem troca a classificação (CST, cClassTrib, cIndOp); não calcula o imposto que vai na
// DPS (quem calcula é o Sistema Nacional); não mexe nos dados da nota. Só diz "pode", "pode com confirmação" ou "não pode".
import DADOS from "./lc214-dados.json";
import { CRONOGRAMA } from "./ibscbs-cronograma.js";
import { agoraBelem } from "./nfe.js";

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
 * Serviço da lista da LC 116 = item 1 a 40 do código de tributação nacional; fora disso, alíneas e a h.
 * Devolve { desde: "AAAA-MM-DD", regra: texto da regra aplicada, fonte }.
 */
export function inicioObrigatoriedade({ categoria, cTribNac, plataformaDigital = false }) {
  const sub = subitemLc116(cTribNac);
  const item = Number(sub.split(".")[0]);
  const daLista = item >= 1 && item <= 40;
  const r = CRONOGRAMA.regras.find((x) => x.categorias.includes(categoria) && (
    x.plataforma ? plataformaDigital : x.subitens ? x.subitens.includes(sub) : x.listaLc116 ? daLista : true));
  return { desde: r.desde, regra: r.texto, fonte: CRONOGRAMA.fonte };
}

/** Classificação que a DPS vai levar (mesma regra de montarDps): a da nota (cópia/substituição) ou a da empresa. */
export function classificacaoEnviada(emp = {}, d = {}) {
  const rt = d.ibsCbs || (emp.cstIbsCbs && emp.cClassTrib ? { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp } : null);
  return rt && dig(rt.cst).length === 3 && dig(rt.cClassTrib).length === 6 ? { cst: dig(rt.cst), cClassTrib: dig(rt.cClassTrib), cIndOp: dig(rt.cIndOp) } : null;
}

/** Campos de IBS/CBS preenchidos pela metade (na nota ou na Configuração): nunca seguem. */
function preenchidoPelaMetade(emp, d) {
  const fonte = d.ibsCbs ? { cst: d.ibsCbs.cst, cClassTrib: d.ibsCbs.cClassTrib, cIndOp: d.ibsCbs.cIndOp } : { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp };
  const tem = (v) => dig(v).length > 0;
  return (tem(fonte.cst) || tem(fonte.cClassTrib) || tem(fonte.cIndOp)) && !(dig(fonte.cst).length === 3 && dig(fonte.cClassTrib).length === 6);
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
  if (rt.cIndOp && rt.cIndOp.length !== 6) p.push(`O indicador da operação (cIndOp) precisa ter 6 dígitos; está "${rt.cIndOp}".`);
  if (String(competencia || "").slice(0, 7) < "2026-01") p.push("O grupo IBS/CBS só vale para competência a partir de 01/2026 (regra E0850 do Emissor Nacional).");
  return p;
}

/**
 * Decisão da emissão quanto ao IBS/CBS. emp: Configuração da empresa; d: dados da nota (com competencia AAAA-MM-DD).
 * Devolve { situacao: "ok" | "confirmar" | "bloquear", mensagens: [texto], obrigatorioDesde, regra }.
 * - "bloquear": grupo obrigatório ausente, grupo pela metade ou grupo com erro. Não emite de jeito nenhum.
 * - "confirmar": grupo ausente onde ainda é facultativo. Só emite com a confirmação explícita do usuário.
 * - "ok": grupo presente e completo.
 */
export function decidirIbsCbs(emp = {}, d = {}) {
  const categoria = categoriaDaEmpresa(emp);
  const comp = String(d.competencia || agoraBelem().data).slice(0, 10); // sem competência, a DPS usa a data de hoje (montarDps)
  const { desde, regra, fonte } = inicioObrigatoriedade({ categoria, cTribNac: d.cTribNac || emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  const base = { obrigatorioDesde: desde, regra, fonte, categoria };
  if (preenchidoPelaMetade(emp, d))
    return { ...base, situacao: "bloquear", mensagens: [`IBS/CBS preenchido pela metade${d.ibsCbs ? " nesta nota" : " na Configuração"}: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Complete ou apague os dois.`] };
  const rt = classificacaoEnviada(emp, d);
  if (rt) {
    const p = problemasDoGrupo(rt, { cNBS: d.cNBS || emp.cNBS, competencia: comp });
    return p.length ? { ...base, situacao: "bloquear", mensagens: p } : { ...base, situacao: "ok", mensagens: [] };
  }
  if (comp >= desde)
    return { ...base, situacao: "bloquear", mensagens: [`A partir de ${dataBr(desde)} o grupo IBS/CBS é obrigatório nesta NFS-e (${regra}; ${fonte}). Preencha CST, cClassTrib e indicador da operação em Configuração antes de emitir.`] };
  return { ...base, situacao: "confirmar", mensagens: [`Esta nota vai sair SEM o grupo IBS/CBS. Na competência ${comp.slice(5, 7)}/${comp.slice(0, 4)} ele ainda não é obrigatório para esta empresa e este serviço (obrigatório para fatos geradores a partir de ${dataBr(desde)}). Nota autorizada não quer dizer imposto em ordem: confira com o contador.`] };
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
  const { desde, regra } = inicioObrigatoriedade({ categoria, cTribNac: emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  if (preenchidoPelaMetade(emp, {})) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: "IBS/CBS preenchido pela metade: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Enquanto estiver assim, nenhuma NFS-e sai." });
  else {
    const rt = classificacaoEnviada(emp, {});
    if (rt) {
      for (const t of problemasDoGrupo(rt, { cNBS: emp.cNBS, competencia: hoje })) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: t });
      if (!rt.cIndOp) av("cIndOp", "Sem indicador da operação (cIndOp): o governo deduz o local de incidência do IBS sozinho.");
    } else if (hoje >= desde) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: `Sem CST e cClassTrib do IBS/CBS: obrigatórios desde ${dataBr(desde)} (${regra}). Enquanto faltar, a emissão fica bloqueada.` });
    else av("ibsCbs", `Sem CST e cClassTrib do IBS/CBS: até ${dataBr(desde)} a nota pode sair sem o grupo, com confirmação a cada emissão. Para fatos geradores a partir de ${dataBr(desde)} (${regra}), a emissão será bloqueada.`);
  }
  return a;
}
