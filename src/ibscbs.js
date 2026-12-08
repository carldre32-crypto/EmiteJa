// IBS/CBS: alíquotas por vigência (escolhidas pela competência da nota, nunca pela data de hoje) e conferência
// do que o Sistema Nacional calculou na NFS-e autorizada. O EmiteJá não manda alíquota nem valor de IBS/CBS na DPS:
// só CST, cClassTrib e cIndOp. Quem calcula é o Sistema Nacional; aqui só conferimos o resultado.
//
// Fontes (LC 214/2025):
// - 2026, art. 343: CBS 0,9% e IBS 0,1% (alíquota estadual; municipal zero). Só destaque, sem pagamento.
// - 2027 e 2028, arts. 344 e 347: IBS estadual 0,05% + municipal 0,05%; CBS = alíquota de referência menos 0,1 ponto.
//   A referência é fixada por resolução do Senado (prazo 15/12/2026); até lá vale a estimativa do TCU (11,3% - 0,1 = 11,2%).
// - 2029 em diante: depende de resoluções que ainda não existem; não há conferência.
const vigencias = [
  { de: "2026-01", ate: "2026-12", cbs: 0.9, ibsUf: 0.1, ibsMun: 0, fonte: "LC 214/2025, art. 343 (ano de teste)" },
  { de: "2027-01", ate: "2028-12", cbs: 11.2, ibsUf: 0.05, ibsMun: 0.05, cbsProvisoria: true, fonte: "LC 214/2025, arts. 344 e 347 (CBS provisória até a resolução do Senado)" },
];

export const VIGENCIAS = vigencias;

/** Parâmetros válidos na competência (AAAA-MM ou AAAA-MM-DD). null fora das vigências conhecidas. */
export function aliquotasNaCompetencia(competencia) {
  const mes = String(competencia || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(mes)) return null;
  return vigencias.find((v) => mes >= v.de && mes <= v.ate) || null;
}

const num = (x) => (x === "" || x == null || !isFinite(Number(x)) ? null : Number(x));
const pct = (x) => String(Number(x).toFixed(2)).replace(".", ",") + "%";

function grupo(xml, nome) {
  const m = String(xml || "").match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : "";
}
const tag = (xml, nome) => grupo(xml, nome).trim();

/**
 * Confere as alíquotas cheias (antes da redução do cClassTrib) que o Sistema Nacional pôs na NFS-e com as da vigência.
 * regime: 1 Simples puro, 2 híbrido, 3 regular (regApIBSCBSSN), ou "normal" para empresa fora do Simples.
 * Devolve { ok, vigencia, divergencias: [texto], aviso } ou null quando não há o que conferir.
 */
export function conferirNfse(nfseXml, competencia, regime = "normal") {
  const v = aliquotasNaCompetencia(competencia);
  const ibs = grupo(nfseXml, "IBSCBS");
  if (!v || !ibs) return null;
  const val = grupo(ibs, "valores");
  const lidas = { cbs: num(tag(grupo(val, "fed"), "pCBS")), ibsUf: num(tag(grupo(val, "uf"), "pIBSUF")), ibsMun: num(tag(grupo(val, "mun"), "pIBSMun")) };
  // Em 2027+ no Simples puro (e na CBS do híbrido) o tributo vai no DAS: a NFS-e pode trazer outra conta; não confere.
  const ano = Number(String(competencia).slice(0, 4));
  const confere = { cbs: ano <= 2026 || regime === "normal" || regime === 3, ibs: ano <= 2026 || regime !== 1 };
  const nomes = { cbs: "CBS", ibsUf: "IBS estadual", ibsMun: "IBS municipal" };
  const divergencias = [];
  for (const k of ["cbs", "ibsUf", "ibsMun"]) {
    if (lidas[k] == null || !(k === "cbs" ? confere.cbs : confere.ibs)) continue;
    if (Math.abs(lidas[k] - v[k]) > 0.0001) {
      const prov = k === "cbs" && v.cbsProvisoria ? " (valor provisório; confira a resolução do Senado)" : "";
      divergencias.push(`${nomes[k]} ${pct(lidas[k])} em vez de ${pct(v[k])}${prov}`);
    }
  }
  const comp = String(competencia).slice(5, 7) + "/" + String(competencia).slice(0, 4);
  return {
    ok: !divergencias.length, vigencia: v, lidas, divergencias,
    aviso: divergencias.length
      ? `IBS/CBS calculados pelo Sistema Nacional diferentes do previsto para a competência ${comp} (${v.fonte}): ${divergencias.join("; ")}.`
      : "",
  };
}
