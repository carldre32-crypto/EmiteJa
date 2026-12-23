// NBS x cClassTrib x INDOP para a NFS-e, só com fontes oficiais:
// 1. Anexo VIII v1.02 (26/10/2026, correlação Item LC 116 x NBS x INDOP x cClassTrib, src/anexo-viii.json): quando o
//    NBS está nele, vale SÓ o que ele relaciona (nenhuma classificação "geral" entra junto).
// 2. NBS fora do Anexo VIII: pares conferidos no validador da Calculadora da RFB (src/lc214-dados.json, nbsCalculadora).
//    É alternativa: o validador só diz se a nomenclatura do cClassTrib admite o NBS, não que a correlação existe.
// NBS x serviço: os NBS que o Anexo VIII relaciona a cada item da LC 116 (nbsDoServico).
// A existência do NBS é pela lista NBS do Anexo B (regra E0316), em src/anexo-b.json.
import ANEXO_VIII from "./anexo-viii.json";
import ANEXO_B from "./anexo-b.json";
import DADOS from "./lc214-dados.json";
import { temReducao } from "./beneficio.js";

export const FONTE_ANEXO_VIII = ANEXO_VIII.fonte;
const NBS_ANEXO_B = new Set(ANEXO_B.nbs);

/** O NBS (9 dígitos) existe na lista NBS do Anexo B (E0316)? */
export const nbsNoAnexoB = (nbs) => NBS_ANEXO_B.has(String(nbs || ""));

// Item da LC 116 no Anexo VIII: 4 dígitos (17.19), ou 6 nos códigos nacionais 99.xx.xx.
const ITENS = ANEXO_VIII.itens, chaveItem = (cTribNac) => [cTribNac, cTribNac.slice(0, 4)].find((k) => Object.hasOwn(ITENS, k)) || "";
const pontos = (k) => k.match(/../g).join(".");

/**
 * { fonte: "anexo-viii" | "calculadora", lista: [cClassTrib], indop: [cIndOp] } ou null se o NBS não está em nenhuma.
 * Com o serviço (cTribNac), vale o par item x NBS: o mesmo NBS tem classificações diferentes conforme o item (ex.: 113031000 é
 * 000001 no 17.01 e 200052 no 17.14). Sem o serviço, ou com item fora do anexo, a soma de todos os itens do NBS.
 * NBS de outro item (só segue com a exceção do contador): foraDoItem = true e a lista é a mais restrita, só o que o anexo dá a esse
 * NBS em todos os itens dele e, se for redução, que ele também dê ao item do serviço. A exceção não abre redução nova.
 */
export function classTribDoNbs(nbs, cTribNac) {
  const n = String(nbs || ""), k = chaveItem(String(cTribNac || "")), par = k && Object.hasOwn(ITENS[k], n) && ITENS[k][n];
  if (par) return { fonte: "anexo-viii", lista: par.cClassTrib, indop: par.indop };
  const doNbs = Object.values(ITENS).map((i) => i[n]).filter(Boolean);
  if (k && doNbs.length) return { fonte: "anexo-viii", foraDoItem: true, indop: ANEXO_VIII.nbs[n].indop,
    lista: ANEXO_VIII.nbs[n].cClassTrib.filter((c) => doNbs.every((p) => p.cClassTrib.includes(c)) && (!temReducao(c) || Object.values(ITENS[k]).some((p) => p.cClassTrib.includes(c)))) };
  const a8 = Object.hasOwn(ANEXO_VIII.nbs, n) ? ANEXO_VIII.nbs[n] : null;
  if (a8) return { fonte: "anexo-viii", lista: a8.cClassTrib, indop: a8.indop };
  const calc = Object.hasOwn(DADOS.nbsCalculadora || {}, n) ? DADOS.nbsCalculadora[n] : null;
  return calc ? { fonte: "calculadora", lista: calc, indop: [] } : null;
}

/**
 * O NBS combina com o serviço (cTribNac, 6 dígitos)? Pelo Anexo VIII:
 * - { situacao: "ok" }: o anexo relaciona o NBS ao item;
 * - { situacao: "incompativel" }: o anexo tem o item e tem o NBS, mas relaciona o NBS só a outros itens;
 * - { situacao: "sem-correlacao" }: o item ou o NBS não está no anexo, não dá para afirmar.
 * item, admitidos (NBS do item) e itensDoNbs servem para a mensagem.
 */
export function nbsDoServico(nbs, cTribNac) {
  const n = String(nbs || ""), k = chaveItem(String(cTribNac || "")), admitidos = k ? Object.keys(ITENS[k]) : [];
  const itensDoNbs = Object.keys(ITENS).filter((i) => Object.hasOwn(ITENS[i], n)).map(pontos);
  const situacao = admitidos.includes(n) ? "ok" : k && itensDoNbs.length ? "incompativel" : "sem-correlacao";
  return { situacao, item: k ? pontos(k) : "", admitidos, itensDoNbs };
}

/** Texto da divergência confirmada entre NBS e serviço, ou "" se não há (ou se não dá para afirmar). */
export function incompatibilidadeNbs(nbs, serv) {
  const r = nbsDoServico(nbs, serv);
  if (r.situacao !== "incompativel") return "";
  return `O NBS ${nbs} não combina com o serviço ${serv}: pelo Anexo VIII v1.02 da NFS-e, ele é do item ${r.itensDoNbs.slice(0, 6).join(", ")}${r.itensDoNbs.length > 6 ? " e outros" : ""}, não do ${r.item}. Para o ${r.item}, o anexo relaciona: ${r.admitidos.slice(0, 8).join(", ")}${r.admitidos.length > 8 ? ` e mais ${r.admitidos.length - 8}` : ""}. Confira com o contador e corrija o NBS ou o código do serviço; o EmiteJá não troca sozinho.`;
}
