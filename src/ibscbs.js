// IBS/CBS: alíquotas por vigência (escolhidas pela competência da nota, nunca pela data de hoje) e conferência
// do que o Sistema Nacional calculou na NFS-e autorizada. O EmiteJá não manda alíquota nem valor de IBS/CBS na DPS:
// só CST, cClassTrib e cIndOp. Quem calcula é o Sistema Nacional; aqui só conferimos o resultado.
//
// Fontes (LC 214/2025):
// - 2026, art. 343: CBS 0,9% e IBS 0,1% (alíquota estadual; municipal zero). Só destaque, sem pagamento.
// - 2027 e 2028, arts. 344 e 347: IBS estadual 0,05% + municipal 0,05%; CBS = alíquota de referência menos 0,1 ponto.
//   2027: referência 10,5% (Resolução do Senado nº 61/2026, de 10/12/2026) => CBS 10,4%. 2028: sem resolução ainda;
//   estimada com a referência de 2027 e marcada como provisória.
// - Jan e fev/2027: transição. Decisão do STF de 21/12/2026 (ADIs 8.053 e 8.071, acordo homologado ad referendum do
//   Plenário) passou a cobrança da CBS e das novas alíquotas do IBS para 01/03/2027. Não há ato oficial dizendo qual
//   alíquota vai na nota nesses dois meses: nenhuma é presumida (sem prévia nem conferência, só o aviso abaixo).
// - 2029 em diante: depende de resoluções que ainda não existem; não há conferência.
const vigencias = [
  { de: "2026-01", ate: "2026-12", cbs: 0.9, ibsUf: 0.1, ibsMun: 0, fonte: "LC 214/2025, art. 343 (ano de teste)" },
  { de: "2027-03", ate: "2027-12", cbs: 10.4, ibsUf: 0.05, ibsMun: 0.05, fonte: "LC 214/2025, arts. 344 e 347; CBS de referência 10,5% pela Resolução do Senado nº 61/2026 (cobrança a partir de 01/03/2027, decisão do STF nas ADIs 8.053 e 8.071)" },
  { de: "2028-01", ate: "2028-12", cbs: 10.4, ibsUf: 0.05, ibsMun: 0.05, cbsProvisoria: true, fonte: "LC 214/2025, arts. 344 e 347 (CBS de 2028 estimada com a referência de 2027 até a resolução do Senado para 2028)" },
];

export const TRANSICAO = { de: "2027-01", ate: "2027-02" };
/** Texto do aviso quando a competência cai em jan ou fev/2027 (transição sem alíquota oficial definida); senão null. */
export function transicaoNaCompetencia(competencia) {
  const mes = String(competencia || "").slice(0, 7);
  if (!(mes >= TRANSICAO.de && mes <= TRANSICAO.ate)) return null;
  return `Competência ${mes.slice(5, 7)}/${mes.slice(0, 4)}: período de transição. A decisão do STF de 21/12/2026 (ADIs 8.053 e 8.071, acordo homologado, ainda sem referendo do Plenário) passou a cobrança da CBS e das novas alíquotas do IBS para 01/03/2027, e não há ato oficial dizendo qual alíquota vai na nota em janeiro e fevereiro. O EmiteJá não calcula a prévia nem confere as alíquotas desta nota: vale o que o Sistema Nacional calcular. O preenchimento de CST, cClassTrib e cIndOp continua nas datas dos Atos Conjuntos RFB/CGIBS 4/2026 e 7/2026.`;
}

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
 * regime: 1 Simples puro, 2 híbrido, 3 regular (regApIBSCBSSN), "mei", ou "normal" para empresa fora do Simples (regimeDaEmpresa(...).apuracao).
 * Simples puro e MEI (e a CBS do híbrido): o aviso diz que o valor é informativo, porque o devido é o do DAS (noDas: tudo no DAS).
 * Devolve { ok, vigencia, divergencias: [texto], aviso } ou null quando não há o que conferir.
 */
export function conferirNfse(nfseXml, competencia, regime = "normal") {
  const v = aliquotasNaCompetencia(competencia);
  const ibs = grupo(nfseXml, "IBSCBS");
  const transicao = transicaoNaCompetencia(competencia);
  const noDas = regime === 1 || regime === "mei";
  const informativo = noDas ? " Os valores de IBS/CBS desta nota são só informativos: esta empresa recolhe pelo DAS e nada é devido por fora dele."
    : regime === 2 ? " A CBS desta nota é só informativa: nesta empresa ela é recolhida no DAS." : "";
  if (ibs && transicao) return { ok: true, transicao: true, noDas, vigencia: null, divergencias: [], aviso: transicao + informativo };
  if (!v || !ibs) return null;
  const val = grupo(ibs, "valores");
  const lidas = { cbs: num(tag(grupo(val, "fed"), "pCBS")), ibsUf: num(tag(grupo(val, "uf"), "pIBSUF")), ibsMun: num(tag(grupo(val, "mun"), "pIBSMun")) };
  // Em 2027+ no Simples puro (e na CBS do híbrido) o tributo vai no DAS: a NFS-e pode trazer outra conta; não confere.
  const ano = Number(String(competencia).slice(0, 4));
  const confere = { cbs: ano <= 2026 || regime === "normal" || regime === 3, ibs: ano <= 2026 || (regime != null && regime !== 1 && regime !== "mei") };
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
    ok: !divergencias.length, noDas, vigencia: v, lidas, divergencias,
    aviso: divergencias.length
      ? `IBS/CBS calculados pelo Sistema Nacional diferentes do previsto para a competência ${comp} (${v.fonte}): ${divergencias.join("; ")}.${informativo}`
      : "",
  };
}
