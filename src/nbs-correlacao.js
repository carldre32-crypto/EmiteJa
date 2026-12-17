// NBS x cClassTrib x INDOP para a NFS-e, só com fontes oficiais:
// 1. Anexo VIII v1.02 (26/10/2026, correlação Item LC 116 x NBS x INDOP x cClassTrib, src/anexo-viii.json): quando o
//    NBS está nele, vale SÓ o que ele relaciona (nenhuma classificação "geral" entra junto).
// 2. NBS fora do Anexo VIII: pares conferidos no validador da Calculadora da RFB (src/lc214-dados.json, nbsCalculadora).
//    É alternativa: o validador só diz se a nomenclatura do cClassTrib admite o NBS, não que a correlação existe.
// A existência do NBS é pela lista NBS do Anexo B (regra E0316), em src/anexo-b.json.
import ANEXO_VIII from "./anexo-viii.json";
import ANEXO_B from "./anexo-b.json";
import DADOS from "./lc214-dados.json";

export const FONTE_ANEXO_VIII = ANEXO_VIII.fonte;
const NBS_ANEXO_B = new Set(ANEXO_B.nbs);

/** O NBS (9 dígitos) existe na lista NBS do Anexo B (E0316)? */
export const nbsNoAnexoB = (nbs) => NBS_ANEXO_B.has(String(nbs || ""));

/** { fonte: "anexo-viii" | "calculadora", lista: [cClassTrib], indop: [cIndOp] } ou null se o NBS não está em nenhuma. */
export function classTribDoNbs(nbs) {
  const n = String(nbs || "");
  const a8 = Object.hasOwn(ANEXO_VIII.nbs, n) ? ANEXO_VIII.nbs[n] : null;
  if (a8) return { fonte: "anexo-viii", lista: a8.cClassTrib, indop: a8.indop };
  const calc = Object.hasOwn(DADOS.nbsCalculadora || {}, n) ? DADOS.nbsCalculadora[n] : null;
  return calc ? { fonte: "calculadora", lista: calc, indop: [] } : null;
}
