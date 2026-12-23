// Visualização da NFS-e ANTES do envio: desenha a DPS que seria enviada no mesmo DANFSe das notas emitidas.
// Só leitura: nada é assinado, numerado, gravado ou transmitido. O que só o Sistema Nacional define (chave, número,
// município de incidência) sai com traço; IBS/CBS e ISS retido são a previsão do EmiteJá, nunca enviada na DPS.
import ANEXO_B from "./anexo-b.json";
import { esc, docId } from "./nfe.js";
import { danfseHtml, municipio } from "./danfse.js";
import { pct } from "./faltas.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const r2 = (x) => (Math.round((x + Number.EPSILON) * 100) / 100).toFixed(2);
const tag = (n, v) => (v === undefined || v === null || v === "" ? "" : `<${n}>${esc(String(v))}</${n}>`);
const lido = (xml, n) => (xml.match(new RegExp(`<${n}>([^<]*)</${n}>`)) || [])[1] || "";

/** O serviço que a DPS declara, em texto, para a pessoa confirmar em cada emissão. */
export function servicoDaDps(xml) {
  const c = lido(xml, "cTribNac"), partes = [`${c} ${ANEXO_B.codigos[c] || "(fora da lista nacional)"}`.replace(/\.+$/, "")];
  for (const [n, t] of [["cNBS", "NBS"], ["cClassTrib", "cClassTrib"], ["cIndOp", "cIndOp"]]) if (lido(xml, n)) partes.push(`${t} ${lido(xml, n)}`);
  // Local e retenção têm valor inicial na tela: entram aqui para a pessoa confirmar o que vai na nota.
  const [nome, uf] = municipio(lido(xml, "cLocPrestacao")) || [lido(xml, "cLocPrestacao"), ""];
  partes.push(`prestado em ${nome}${uf ? "/" + uf : ""}`, lido(xml, "tpRetISSQN") === "1" ? "ISS não retido" : "ISS retido");
  return partes.join(" · ");
}

/** dpsXml: o de montarDps; previa: o de previaIbsCbs para os mesmos dados. Devolve o HTML da folha, marcada como prévia. */
export function visualizarHtml(dpsXml, { emp, dados, previa }) {
  const nomeMun = (cod) => municipio(cod)?.[0] || "";
  const valor = Number(dados.valor), retido = Number(dados.retencao) !== 1;
  const aliq = pct(dados.aliquota ?? emp.aliqIss);
  const iss = retido && aliq > 0 ? r2(valor * aliq / 100) : "";
  const liq = r2(valor - Number(iss || 0));
  const cMun = dig(emp.cMun);
  const emit = `<emit><CNPJ>${docId(emp.cnpj)}</CNPJ>${tag("xNome", emp.razao)}<enderNac>${tag("xLgr", emp.logradouro)}${tag("nro", emp.numero)}${tag("xCpl", emp.complemento)}${tag("xBairro", emp.bairro)}${tag("cMun", cMun)}${tag("UF", municipio(cMun)?.[1])}${tag("CEP", dig(emp.cep))}</enderNac></emit>`;
  let ibs = "";
  const v = previa.valores, a = previa.aliquotas, red = previa.classificacao.reducao;
  if (v && /<IBSCBS>/.test(dpsXml)) {
    // vTotNF só em 2026 (IBS/CBS de teste, fora do total); depois disso quem define é o Sistema Nacional.
    const tot = previa.competencia.startsWith("2026") ? tag("vTotNF", liq) : "";
    ibs = `<IBSCBS><valores>${tag("vBC", r2(previa.base.bc))}` +
      `<uf>${tag("pIBSUF", a.ibsUf.cheia)}${tag("pRedAliqUF", a.ibsUf.reducao)}${tag("pAliqEfetUF", a.ibsUf.efetiva)}</uf>` +
      `<mun>${tag("pIBSMun", a.ibsMun.cheia)}${tag("pRedAliqMun", a.ibsMun.reducao)}${tag("pAliqEfetMun", a.ibsMun.efetiva)}</mun>` +
      `<fed>${a.cbs ? tag("pCBS", a.cbs.cheia) + tag("pRedAliqCBS", a.cbs.reducao) + tag("pAliqEfetCBS", a.cbs.efetiva) : ""}</fed></valores>` +
      `<totCIBS>${tot}<gIBS>${tag("vIBSTot", r2(v.ibs))}<gIBSUFTot>${tag("vIBSUF", r2(v.ibsUf))}</gIBSUFTot><gIBSMunTot>${tag("vIBSMun", r2(v.ibsMun))}</gIBSMunTot></gIBS><gCBS>${a.cbs ? tag("vCBS", r2(v.cbs)) : ""}</gCBS></totCIBS></IBSCBS>`;
  }
  // IBS/CBS dentro do DAS: sem alíquota, redução nem valor do regime regular; o total é o líquido (regra E1555, NT 009).
  else if (/<IBSCBS>/.test(dpsXml) && previa.noDas) ibs = `<IBSCBS><totCIBS>${tag("vTotNF", liq)}</totCIBS></IBSCBS>`;
  // Sem valores (ex.: jan e fev/2027) o percentual de redução ainda aparece: vem da tabela do cClassTrib, não da alíquota.
  else if (/<IBSCBS>/.test(dpsXml) && red && !(previa.direito?.exige && !previa.direito.ok) && (red.ibsUf || red.ibsMun || red.cbs))
    ibs = `<IBSCBS><valores><uf>${tag("pRedAliqUF", red.ibsUf)}</uf><mun>${tag("pRedAliqMun", red.ibsMun)}</mun><fed>${tag("pRedAliqCBS", previa.regime === 2 ? "" : red.cbs)}</fed></valores></IBSCBS>`;
  const xml = `<NFSe><infNFSe>${tag("xLocEmi", nomeMun(lido(dpsXml, "cLocEmi")))}${tag("xLocPrestacao", nomeMun(lido(dpsXml, "cLocPrestacao")))}` +
    `${tag("xTribNac", ANEXO_B.codigos[lido(dpsXml, "cTribNac")])}${emit}` +
    `<valores>${iss ? tag("vBC", r2(valor)) + tag("pAliqAplic", aliq) + tag("vISSQN", iss) + tag("vTotalRet", iss) : ""}${tag("vLiq", liq)}</valores>${ibs}${dpsXml}</infNFSe></NFSe>`;
  return danfseHtml(xml, { previa: true });
}
