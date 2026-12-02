// DANFSe no leiaute nacional (DANFSe v2.0), montado a partir do XML da NFS-e.
// É usado quando não dá para baixar o PDF oficial do ADN (sem certificado aberto ou serviço fora do ar).
import { campo } from "./sefaz.js";
import { esc } from "./nfe.js";

const brl = (v) => (v === "" || v == null ? "-" : "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v === "" || v == null ? "-" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %");
const fmtDoc = (d) => !d ? "-" : d.length === 14 ? d.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d;
const fmtDh = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : "-");
const fmtD = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "-");
const fone = (f) => (!f ? "-" : f.length >= 10 ? `(${f.slice(0, 2)}) ${f.slice(2, -4)}-${f.slice(-4)}` : f);
const cep = (c) => (c && c.length === 8 ? `${c.slice(0, 2)}.${c.slice(2, 5)}-${c.slice(5)}` : c || "-");
const ibge = (c) => (c && c.length === 7 ? `${c.slice(0, 2)}.${c.slice(2)}` : c || "-");
const ctn = (c) => (c && c.length === 6 ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : c || "-");
const nbs = (c) => (c && c.length === 9 ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : c || "-");
const SIMPLES = { 1: "Não Optante", 2: "Optante - Microempreendedor Individual (MEI)", 3: "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)" };
const REGAP = { 1: "Regime de apuração dos tributos federais e municipal pelo Simples Nacional", 2: "Federais pelo SN e ISSQN fora do SN", 3: "Federais e municipal fora do SN" };

export function danfseHtml(nfseXml, { cancelada = false, aviso = "" } = {}) {
  const c = (b, n) => campo(b || "", n) || "";
  const inf = c(nfseXml, "infNFSe") || nfseXml;
  const chave = (String(nfseXml).match(/Id="NFS([0-9A-Z]{50})"/) || [])[1] || "";
  const emit = c(inf, "emit"), endE = c(emit, "enderNac");
  const dps = c(inf, "infDPS"), prest = c(dps, "prest"), reg = c(prest, "regTrib");
  const toma = c(dps, "toma"), endT = c(toma, "end"), endTN = c(endT, "endNac");
  const cServ = c(dps, "cServ"), tribMun = c(dps, "tribMun"), vNfse = c(inf, "valores");
  const ibsDps = c(dps, "IBSCBS"), ibsNf = (String(inf).match(/<IBSCBS>(?:(?!<\/IBSCBS>)[\s\S])*<totCIBS>[\s\S]*?<\/IBSCBS>/) || [""])[0];
  const homolog = c(dps, "tpAmb") === "2" || c(inf, "ambGer") === "2";
  const docT = c(toma, "CNPJ") || c(toma, "CPF") || c(toma, "NIF");
  const ret = c(tribMun, "tpRetISSQN");
  const v = (x) => esc(x === "" || x == null ? "-" : x);
  const cel = (rot, val, extra = "") => `<div class="c"${extra}><span class="l">${esc(rot)}</span><span class="v">${val}</span></div>`;
  const linha = (...cs) => `<div class="r">${cs.join("")}</div>`;
  const tit = (t, resto = "") => `<div class="t">${esc(t)}${resto}</div>`;
  const ende = (e, n) => [c(e, "xLgr"), c(e, "nro"), c(e, "xCpl"), c(e, "xBairro")].filter(Boolean).join(", ") || "-";
  const consulta = `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;

  const ibs = c(ibsNf, "valores"), tot = c(ibsNf, "totCIBS");
  const blocoIbs = ibsNf || ibsDps ? tit("TRIBUTAÇÃO IBS/CBS") +
    linha(cel("CST / cClassTrib", v([c(ibsDps, "CST"), c(ibsDps, "cClassTrib")].filter(Boolean).join(" / "))),
      cel("Indicador de Operação / Código IBGE Incidência / Município Incidência", v([c(ibsDps, "cIndOp"), c(ibsNf, "cLocalidadeIncid"), c(ibsNf, "xLocalidadeIncid")].filter(Boolean).join(" / ")), ' style="grid-column:span 3"')) +
    linha(cel("Base de Cálculo Após Exclusões e Reduções", brl(c(ibs, "vBC") || null)),
      cel("Red. Alíquota IBS UF / IBS Mun / CBS", v([c(ibs, "pRedAliqUF"), c(ibs, "pRedAliqMun"), c(ibs, "pRedAliqCBS")].filter(Boolean).map((x) => pct(x)).join(" / "))),
      cel("Alíquota - IBS UF / IBS Mun", v([c(ibs, "pIBSUF"), c(ibs, "pIBSMun")].filter(Boolean).map((x) => pct(x)).join(" / "))),
      cel("Alíquota - CBS", c(ibs, "pCBS") ? pct(c(ibs, "pCBS")) : "-")) +
    linha(cel("Valor Apurado Estadual - IBS", brl(c(tot, "vIBSUF") || null)), cel("Valor Apurado Municipal - IBS", brl(c(tot, "vIBSMun") || null)),
      cel("Valor Total Apurado - IBS", brl(c(tot, "vIBSTot") || null)), cel("Valor Total Apurado - CBS", brl(c(tot, "vCBS") || null))) : "";
  const totIbsCbs = c(tot, "vIBSTot") || c(tot, "vCBS") ? Number(c(tot, "vIBSTot") || 0) + Number(c(tot, "vCBS") || 0) : null;

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFSe ${esc(c(inf, "nNFSe"))}</title>
<style>
@page{size:A4;margin:8mm}
*{box-sizing:border-box}
body{font:7.5pt Arial,Helvetica,sans-serif;color:#000;margin:0;padding:12px;background:#fff}
.pg{max-width:780px;margin:0 auto;position:relative;border:1px solid #000}
.topo{display:grid;grid-template-columns:1fr 1.2fr 1fr;align-items:center;padding:6px 8px;border-bottom:1px solid #000}
.topo b{font-size:11pt}
.r{display:grid;grid-template-columns:repeat(4,1fr);border-bottom:1px solid #bbb}
.c{padding:2px 6px;min-width:0}
.l{display:block;font-size:6pt;font-weight:bold;text-transform:none}
.v{display:block;min-height:10pt;overflow-wrap:anywhere}
.t{font-weight:bold;font-size:7.5pt;padding:3px 6px;border-top:1px solid #000;border-bottom:1px solid #bbb;background:#f2f2f2}
.nao{font-weight:bold;text-align:center;padding:2px;border-top:1px solid #000}
.desc{padding:2px 6px 6px;white-space:pre-wrap;overflow-wrap:anywhere}
.marca{position:absolute;top:320px;left:0;right:0;text-align:center;font-size:30pt;color:rgba(200,0,0,.22);transform:rotate(-20deg);font-weight:bold;pointer-events:none}
.barra{display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px;background:#eef3f0;font:13px system-ui}
.barra button{font:600 14px system-ui;padding:8px 14px;cursor:pointer}
@media print{.barra{display:none}body{padding:0}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir ou salvar em PDF</button>${aviso ? `<span>${esc(aviso)}</span>` : ""}</div>
<div class="pg">
${homolog ? '<div class="marca">NFS-e SEM VALOR FISCAL<br>PRODUÇÃO RESTRITA</div>' : ""}
${cancelada ? '<div class="marca" style="top:460px">NFS-e CANCELADA</div>' : ""}
<div class="topo"><div><b>DANFSe v2.0</b><br>Documento Auxiliar da NFS-e</div>
  <div style="text-align:center"><b>${v(c(inf, "xLocEmi"))}</b></div>
  <div style="text-align:right">Ambiente Gerador: ${v(c(inf, "ambGer"))}<br>Tipo de Ambiente: ${v(c(dps, "tpAmb"))}</div></div>
${linha(cel("CHAVE DE ACESSO DA NFS-e", v(chave), ' style="grid-column:span 3"'), cel("Consulta", `<span style="font-size:6pt">${esc(consulta)}</span>`))}
${linha(cel("NÚMERO DA NFS-e", v(c(inf, "nNFSe"))), cel("COMPETÊNCIA DA NFS-e", fmtD(c(dps, "dCompet"))), cel("DATA E HORA DA EMISSÃO DA NFS-e", fmtDh(c(inf, "dhProc"))), cel("SITUAÇÃO DA NFS-e", cancelada ? "NFS-e Cancelada" : "NFS-e Gerada"))}
${linha(cel("NÚMERO DA DPS", v(c(dps, "nDPS"))), cel("SÉRIE DA DPS", v(c(dps, "serie"))), cel("DATA E HORA DA EMISSÃO DA DPS", fmtDh(c(dps, "dhEmi"))), cel("FINALIDADE", "NFS-e regular"))}
${tit("PRESTADOR / FORNECEDOR")}
${linha(cel("CNPJ / CPF / NIF", fmtDoc(c(emit, "CNPJ") || c(emit, "CPF"))), cel("Indicador Municipal (Inscrição)", v(c(emit, "IM"))), cel("Telefone", fone(c(emit, "fone"))), cel("E-mail", v(c(emit, "email").toLowerCase())))}
${linha(cel("Nome / Nome Empresarial", v(c(emit, "xNome")), ' style="grid-column:span 2"'), cel("Município / Sigla UF", v(`${c(inf, "xLocEmi")} / ${c(endE, "UF")}`)), cel("Código IBGE / CEP", `${ibge(c(endE, "cMun"))} / ${cep(c(endE, "CEP"))}`))}
${linha(cel("Endereço", v(ende(endE)), ' style="grid-column:span 2"'), cel("Simples Nacional na Data de Competência", v(SIMPLES[c(reg, "opSimpNac")])), cel("Regime de Apuração Tributária pelo SN", v(REGAP[c(reg, "regApTribSN")])))}
${docT ? tit("TOMADOR / ADQUIRENTE") +
  linha(cel("CNPJ / CPF / NIF", fmtDoc(docT)), cel("Indicador Municipal (Inscrição)", v(c(toma, "IM"))), cel("Telefone", fone(c(toma, "fone"))), cel("E-mail", v(c(toma, "email")))) +
  linha(cel("Nome / Nome Empresarial", v(c(toma, "xNome")), ' style="grid-column:span 2"'), cel("Código IBGE / CEP", `${ibge(c(endTN, "cMun"))} / ${cep(c(endTN, "CEP"))}`), cel("Endereço", v(ende(endT)))) : '<div class="nao">TOMADOR/ADQUIRENTE NÃO IDENTIFICADO NA NFS-e</div>'}
<div class="nao">DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e</div>
<div class="nao">INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e</div>
${tit("SERVIÇO PRESTADO")}
${linha(cel("Código de Tributação Nacional/Municipal", v(ctn(c(cServ, "cTribNac")) + (c(cServ, "cTribMun") ? " / " + c(cServ, "cTribMun") : ""))), cel("Código da NBS", nbs(c(cServ, "cNBS"))), cel("Local da Prestação", v(c(inf, "xLocPrestacao"))), cel("Descrição do código", v(c(inf, "xTribNac"))))}
<div class="c"><span class="l">Descrição do Serviço</span></div><div class="desc">${v(c(cServ, "xDescServ"))}</div>
${tit("TRIBUTAÇÃO MUNICIPAL (ISSQN)")}
${linha(cel("Tipo de Tributação do ISSQN", c(tribMun, "tribISSQN") === "1" ? "Operação Tributável" : v(c(tribMun, "tribISSQN"))), cel("Município de Incidência do ISSQN", v(c(inf, "xLocIncid"))), cel("Retenção do ISSQN", ret === "1" ? "Não Retido" : ret ? "Retido" : "-"), cel("ISSQN Apurado", brl(c(vNfse, "vISSQN") || null)))}
${linha(cel("BC ISSQN", brl(c(vNfse, "vBC") || null)), cel("Alíquota Aplicada", c(vNfse, "pAliqAplic") ? pct(c(vNfse, "pAliqAplic")) : "-"), cel("Total das Retenções", brl(c(vNfse, "vTotalRet") || null)), cel("", ""))}
${blocoIbs}
${tit("VALOR TOTAL DA NFS-e")}
${linha(cel("VALOR DA OPERAÇÃO / SERVIÇO", brl(c(dps, "vServ"))), cel("Desconto Incondicionado", brl(c(dps, "vDescIncond") || null)), cel("Desconto Condicionado", brl(c(dps, "vDescCond") || null)), cel("VALOR LÍQUIDO DA NFS-e", brl(c(vNfse, "vLiq") || c(dps, "vServ"))))}
${totIbsCbs != null ? linha(cel("Total do IBS/CBS", brl(totIbsCbs)), cel("", ""), cel("", ""), cel("", "")) : ""}
${tit("INFORMAÇÕES COMPLEMENTARES")}
<div class="desc">${c(dps, "xInfComp") ? v(c(dps, "xInfComp")) : ""}${c(dps, "pTotTribSN") ? `${c(dps, "xInfComp") ? "\n" : ""}Valor aproximado dos tributos do Simples Nacional: ${pct(c(dps, "pTotTribSN"))}` : ""}</div>
${linha(cel("DATA CIENTIFICAÇÃO:", ""), cel("IDENTIFICAÇÃO E ASSINATURA", ""), cel("N° NFS-e / CHAVE NFS-e", v(`${c(inf, "nNFSe")} / ${chave}`), ' style="grid-column:span 2"'))}
</div></body></html>`;
}
