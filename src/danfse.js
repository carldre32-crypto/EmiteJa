// DANFSe no leiaute oficial "DANFSe v2.0" (NT SE/CGNFS-e 008/2026), montado a partir do XML autorizado da NFS-e.
// Desde 03/08/2026 o governo não gera mais o PDF: cabe ao sistema emissor gerar neste leiaute.
import qrcode from "qrcode-generator";
import LOGO from "../assets/nfse-logo.png";
import { campo } from "./sefaz.js";
import { esc } from "./nfe.js";

const num = (v, d = 2) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const brl = (v) => (v === "" || v == null ? "-" : "R$ " + num(v));
const pct = (v) => (v === "" || v == null ? "-" : num(v) + " %");
const fmtDoc = (d) => !d ? "-" : d.length === 14 ? d.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d;
const fmtDh = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : "-");
const fmtD = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "-");
const fone = (f) => (!f ? "-" : f.length >= 10 ? `(${f.slice(0, 2)}) ${f.slice(2, -4)}-${f.slice(-4)}` : f);
const cep = (c) => (c && c.length === 8 ? `${c.slice(0, 2)}.${c.slice(2, 5)}-${c.slice(5)}` : c || "-");
const ibge = (c) => (c && c.length === 7 ? `${c.slice(0, 2)}.${c.slice(2)}` : c || "-");
const ctn = (c) => (c && c.length === 6 ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : c || "-");
const nbs = (c) => (c && c.length === 9 ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : c || "-");
const SIMPLES = { 1: "Não Optante", 2: "Optante - Microempreendedor Individual (MEI)", 3: "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)" };
const REGAP = { 1: "Regime de apuração dos tributos federais e municipal pelo Simples Nacional", 2: "Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme respectiva legislação municipal do tributo", 3: "Regime de apuração dos tributos federais e municipal pela NFS-e conforme respectivas legislações federal e municipal de cada tributo" };
const TRIB = { 1: "Operação Tributável", 2: "Imunidade", 3: "Exportação de serviço", 4: "Não Incidência" };

function qrSvg(texto) {
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}

export function danfseHtml(nfseXml, { cancelada = false } = {}) {
  const c = (b, n) => campo(b || "", n) || "";
  const inf = c(nfseXml, "infNFSe") || nfseXml;
  const chave = (String(nfseXml).match(/Id="NFS([0-9A-Z]{50})"/) || [])[1] || "";
  const emit = c(inf, "emit"), endE = c(emit, "enderNac");
  const dps = c(inf, "infDPS"), prest = c(dps, "prest"), reg = c(prest, "regTrib");
  const toma = c(dps, "toma"), endT = c(toma, "end"), endTN = c(endT, "endNac");
  const cServ = c(dps, "cServ"), tribMun = c(dps, "tribMun"), tribFed = c(dps, "tribFed"), vNfse = c(inf, "valores");
  const ibsDps = c(dps, "IBSCBS");
  const ibsNf = (String(inf).match(/<IBSCBS>(?:(?!<IBSCBS>)[\s\S])*?<totCIBS>[\s\S]*?<\/IBSCBS>/) || [""])[0];
  const ibs = c(ibsNf, "valores"), tot = c(ibsNf, "totCIBS");
  const docT = c(toma, "CNPJ") || c(toma, "CPF") || c(toma, "NIF");
  const ufE = c(endE, "UF");
  const ret = c(tribMun, "tpRetISSQN");
  const v = (x) => esc(x === "" || x == null ? "-" : x);
  const f = (rot, val, cls = "") => `<div class="f ${cls}"><span class="l">${esc(rot)}</span><span class="v">${val === "" ? "-" : val}</span></div>`;
  const vazio = '<div class="f"></div>';
  const sec = (titulo, linhas) => `<section><div class="g"><div class="f"><span class="s">${esc(titulo)}</span></div>${linhas}</div></section>`;
  const ende = (e) => [c(e, "xLgr"), c(e, "nro"), c(e, "xCpl"), c(e, "xBairro")].filter(Boolean).join(", ") || "-";
  const cidadeT = c(endTN, "cMun") && c(endTN, "cMun") === c(endE, "cMun") ? `${c(inf, "xLocEmi")} / ${ufE}` : "-";
  const consulta = `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;
  const pTot = c(dps, "pTotTrib");
  const lei = c(dps, "pTotTribSN")
    ? `Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: Simples Nacional: ${pct(c(dps, "pTotTribSN"))};`
    : `Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: Federais: ${Number(c(pTot, "pTotTribFed")) ? pct(c(pTot, "pTotTribFed")) : "-"}; Estaduais: ${Number(c(pTot, "pTotTribEst")) ? pct(c(pTot, "pTotTribEst")) : "-"}; Municipais: ${Number(c(pTot, "pTotTribMun")) ? pct(c(pTot, "pTotTribMun")) : "-"};`;
  const totIbsCbs = c(tot, "vIBSTot") || c(tot, "vCBS") ? Number(c(tot, "vIBSTot") || 0) + Number(c(tot, "vCBS") || 0) : null;
  const piscofins = c(tribFed, "piscofins");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFSe ${esc(c(inf, "nNFSe"))}</title>
<style>
@page{size:A4;margin:6mm}
*{box-sizing:border-box}
body{margin:0;background:#e9edf2;font:7.2pt Arial,Helvetica,sans-serif;color:#000}
.folha{width:198mm;min-height:285mm;margin:10px auto;background:#fff;border:1px solid #000;padding:2mm 2.5mm;display:flex;flex-direction:column;position:relative}
.topo{display:grid;grid-template-columns:1fr 1.3fr 1fr;align-items:start;border-bottom:1px solid #000;padding-bottom:2px}
.topo img{height:9mm}
.topo .meio{text-align:center;font-weight:bold;font-size:9.5pt;line-height:1.25}
.topo .dir{font-size:8pt}.topo .dir small{display:block;font-size:6.5pt}
.cab{display:grid;grid-template-columns:3fr 1fr;border-bottom:1px solid #000}
.qr{padding:3px 0 3px 6px;font-size:6pt}.qr svg{width:20mm;height:20mm;display:block;margin:0 0 3px 16mm}
section{border-bottom:1px solid #000}
.g{display:grid;grid-template-columns:repeat(4,1fr);column-gap:6px}
.g3{display:grid;grid-template-columns:repeat(3,1fr);column-gap:6px}
.f{padding:1px 0 2px;min-width:0}
.l{display:block;font-size:6.2pt}
.v{display:block;font-size:7.6pt;overflow-wrap:anywhere}
.s{display:block;font-weight:bold;font-size:7.4pt;white-space:nowrap}
.w2{grid-column:span 2}.w3{grid-column:span 3}.w4{grid-column:1/-1}
.nao{text-align:center;border-bottom:1px solid #000;font-size:7.6pt}
.corte{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.info{flex:1;padding-top:2px}
.rod{display:grid;grid-template-columns:1fr 1fr 2fr;border:1px solid #000;margin-top:2mm}
.rod>div{padding:2px 4px;min-height:10mm}.rod>div+div{border-left:1px solid #000}
.marca{position:absolute;top:110mm;left:0;right:0;text-align:center;font-size:30pt;color:rgba(200,0,0,.22);transform:rotate(-20deg);font-weight:bold;pointer-events:none}
.barra{display:flex;justify-content:center;padding:8px;font:13px system-ui}
.barra button{font:600 14px system-ui;padding:8px 14px;cursor:pointer}
@media print{.barra{display:none}body{background:#fff}.folha{margin:0;border:1px solid #000;min-height:284mm}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir ou salvar em PDF</button></div>
<div class="folha">
${c(dps, "tpAmb") === "2" ? '<div class="marca">NFS-e SEM VALOR FISCAL<br>PRODUÇÃO RESTRITA</div>' : ""}
${cancelada ? '<div class="marca" style="top:160mm">NFS-e CANCELADA</div>' : ""}
<div class="topo"><div><img src="${LOGO}" alt="NFS-e"></div>
  <div class="meio">DANFSe v2.0<br>Documento Auxiliar da NFS-e</div>
  <div class="dir">Município: ${v(c(inf, "xLocEmi"))} - ${v(ufE)}<small>Ambiente Gerador: ${v(c(inf, "ambGer"))}</small><small>Tipo de Ambiente: ${v(c(dps, "tpAmb"))}</small></div></div>
<div class="cab"><div>
  <div class="g">${f("CHAVE DE ACESSO DA NFS-e", v(chave), "w4")}</div>
  <div class="g3">${f("NÚMERO DA NFS-e", v(c(inf, "nNFSe")))}${f("COMPETÊNCIA DA NFS-e", fmtD(c(dps, "dCompet")))}${f("DATA E HORA DA EMISSÃO DA NFS-e", fmtDh(c(inf, "dhProc")))}
  ${f("NÚMERO DA DPS", v(c(dps, "nDPS")))}${f("SÉRIE DA DPS", v(c(dps, "serie")))}${f("DATA E HORA DA EMISSÃO DA DPS", fmtDh(c(dps, "dhEmi")))}
  ${f("EMITENTE DA NFS-e", c(dps, "tpEmit") === "2" ? "Tomador" : c(dps, "tpEmit") === "3" ? "Intermediário" : "Prestador")}${f("SITUAÇÃO DA NFS-e", cancelada ? "NFS-e Cancelada" : "NFS-e Gerada")}${f("FINALIDADE", "NFS-e regular")}</div>
</div><div class="qr">${qrSvg(consulta)}A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e</div></div>
${sec("PRESTADOR / FORNECEDOR",
  f("CNPJ / CPF / NIF", fmtDoc(c(emit, "CNPJ") || c(emit, "CPF"))) + f("Indicador Municipal (Inscrição)", v(c(emit, "IM"))) + f("Telefone", fone(c(emit, "fone"))) +
  f("Nome / Nome Empresarial", v(c(emit, "xNome")), "w2") + f("Município / Sigla UF", v(`${c(inf, "xLocEmi")} / ${ufE}`)) + f("Código IBGE / CEP", `${ibge(c(endE, "cMun"))} / ${cep(c(endE, "CEP"))}`) +
  f("Endereço", v(ende(endE)), "w2") + f("E-mail", v(c(emit, "email").toLowerCase()), "w2") +
  f("Simples Nacional na Data de Competência", `<span class="corte" style="display:block">${v(SIMPLES[c(reg, "opSimpNac")])}</span>`) + f("Regime de Apuração Tributária pelo SN", v(REGAP[c(reg, "regApTribSN")]), "w3"))}
${docT ? sec("TOMADOR / ADQUIRENTE",
  f("CNPJ / CPF / NIF", fmtDoc(docT)) + f("Indicador Municipal (Inscrição)", v(c(toma, "IM"))) + f("Telefone", fone(c(toma, "fone"))) +
  f("Nome / Nome Empresarial", v(c(toma, "xNome")), "w2") + f("Município / Sigla UF", v(cidadeT)) + f("Código IBGE / CEP", `${ibge(c(endTN, "cMun"))} / ${cep(c(endTN, "CEP"))}`) +
  f("Endereço", v(ende(endT)), "w2") + f("E-mail", v(c(toma, "email")), "w2")) : '<div class="nao">TOMADOR / ADQUIRENTE NÃO IDENTIFICADO NA NFS-e</div>'}
<div class="nao">DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e</div>
<div class="nao">INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e</div>
${sec("SERVIÇO PRESTADO",
  f("Código de Tributação Nacional/Municipal", v(ctn(c(cServ, "cTribNac")) + (c(cServ, "cTribMun") ? " / " + c(cServ, "cTribMun") : ""))) + f("Código da NBS", nbs(c(cServ, "cNBS"))) + f("Local da Prestação / Sigla UF / País", v(`${c(inf, "xLocPrestacao")} / ${ufE} / -`)) +
  `<div class="f w4"><span class="v">${v((c(inf, "xTribMun") || c(inf, "xTribNac")).toUpperCase())}</span></div>` +
  f("Descrição do Serviço", `<span style="white-space:pre-wrap">${v(c(cServ, "xDescServ"))}</span>`, "w4"))}
${sec("TRIBUTAÇÃO MUNICIPAL (ISSQN)",
  f("Tipo de Tributação do ISSQN", v(TRIB[c(tribMun, "tribISSQN")])) + f("Município / Sigla UF / País de Incidência do ISSQN", v(`${c(inf, "xLocIncid")} / ${ufE} / -`), "w2") +
  f("BC ISSQN", brl(c(vNfse, "vBC") || null)) + f("Alíquota Aplicada", c(vNfse, "pAliqAplic") ? pct(c(vNfse, "pAliqAplic")) : "-") + f("Retenção do ISSQN", ret === "1" ? "Não Retido" : ret === "2" ? "Retido pelo Tomador" : ret === "3" ? "Retido pelo Intermediário" : "-") + f("ISSQN Apurado", brl(c(vNfse, "vISSQN") || null)))}
${sec("TRIBUTAÇÃO FEDERAL (EXCETO CBS)",
  f("IRRF", brl(c(tribFed, "vRetIRRF") || null)) + f("Contribuição Previdenciária - Retida", brl(c(tribFed, "vRetCP") || null)) + f("Contribuições Sociais - Retidas", brl(c(tribFed, "vRetCSLL") || null)) +
  f("PIS - Débito Apuração Própria", brl(c(piscofins, "vPis") || null)) + f("COFINS - Débito Apuração Própria", brl(c(piscofins, "vCofins") || null)) + f("Descrição Contrib. Sociais - Retidas", c(piscofins, "tpRetPisCofins") ? v(c(piscofins, "tpRetPisCofins")) : "0 - PIS/COFINS/CSLL Não Retidos", "w2"))}
${ibsNf || ibsDps ? sec("TRIBUTAÇÃO IBS/CBS",
  f("CST / cClassTrib", v([c(ibsDps, "CST"), c(ibsDps, "cClassTrib")].filter(Boolean).join(" / "))) +
  f("Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF", v([c(ibsDps, "cIndOp"), c(ibsNf, "cLocalidadeIncid"), c(ibsNf, "xLocalidadeIncid"), ufE].filter(Boolean).join(" / ")), "w2") +
  f("Exclusões e Reduções da Base de Cálculo", brl(c(ibs, "vCalcReeRepRes") || (c(ibs, "vBC") ? 0 : null))) + f("Base de Cálculo Após Exclusões e Reduções", brl(c(ibs, "vBC") || null)) +
  f("Red. Alíquota IBS / Red. Alíquota CBS", v([c(ibs, "pRedAliqUF"), c(ibs, "pRedAliqMun"), c(ibs, "pRedAliqCBS")].filter(Boolean).map(pct).join(" / "))) + f("Alíquota - IBS UF / IBS Mun", v([c(ibs, "pIBSUF"), c(ibs, "pIBSMun")].filter(Boolean).map(pct).join(" / "))) +
  f("Alíq. Efetiva Municipal - IBS", pct(c(ibs, "pAliqEfetMun") || null)) + f("Valor Apurado Municipal - IBS", brl(c(tot, "vIBSMun") || null)) + f("Alíq. Efetiva Estadual - IBS", pct(c(ibs, "pAliqEfetUF") || null)) + f("Valor Apurado Estadual - IBS", brl(c(tot, "vIBSUF") || null)) +
  f("Valor Total Apurado - IBS", brl(c(tot, "vIBSTot") || null)) + f("Alíquota - CBS", pct(c(ibs, "pCBS") || null)) + f("Alíquota Efetiva - CBS", pct(c(ibs, "pAliqEfetCBS") || null)) + f("Valor Total Apurado - CBS", brl(c(tot, "vCBS") || null))) : ""}
${sec("VALOR TOTAL DA NFS-e",
  f("VALOR DA OPERAÇÃO / SERVIÇO", brl(c(dps, "vServ"))) + f("Desconto Incondicionado", brl(c(dps, "vDescIncond") || null)) + f("Desconto Condicionado", brl(c(dps, "vDescCond") || null)) +
  f("Total das Retenções (ISSQN / Federais)", brl(c(vNfse, "vTotalRet") || null)) + f("VALOR LÍQUIDO DA NFS-e", brl(c(vNfse, "vLiq") || c(dps, "vServ"))) + f("Total do IBS/CBS", totIbsCbs != null ? brl(totIbsCbs) : "-") + f("VALOR LÍQUIDO DA NFS-e + IBS/CBS", brl(c(tot, "vTotNF") || c(vNfse, "vLiq") || c(dps, "vServ"))))}
<div class="info"><span class="s">INFORMAÇÕES COMPLEMENTARES</span><br><div style="white-space:pre-wrap;margin-top:6px">${esc(lei)}${c(dps, "xInfComp") ? "\n" + v(c(dps, "xInfComp")) : ""}</div></div>
<div class="rod"><div><span class="l">DATA CIENTIFICAÇÃO:</span></div><div><span class="l">IDENTIFICAÇÃO E ASSINATURA</span></div><div><span class="l">N° NFS-e / CHAVE NFS-e</span><span class="v">${v(`${c(inf, "nNFSe")} / ${chave}`)}</span></div></div>
</div></body></html>`;
}
