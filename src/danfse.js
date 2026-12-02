// DANFSe simplificado em HTML a partir do XML da NFS-e Nacional.
import { campo } from "./sefaz.js";
import { esc } from "./nfe.js";

const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDoc = (d) => d && d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : d && d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : (d || "");
const fmtData = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : "";

export function danfseHtml(nfseXml, { cancelada = false } = {}) {
  const g = (b, n) => esc(campo(b || "", n) || "");
  const inf = campo(nfseXml, "infNFSe") || nfseXml;
  const chave = (String(nfseXml).match(/Id="NFS(\d{50})"/) || [])[1] || "";
  const emit = campo(inf, "emit") || "";
  const ender = campo(emit, "enderNac") || "";
  const dps = campo(inf, "infDPS") || "";
  const toma = campo(dps, "toma") || "";
  const tomaEnd = campo(toma, "end") || "";
  const cServ = campo(dps, "cServ") || "";
  const valores = campo(inf, "valores") || "";
  const tribMun = campo(dps, "tribMun") || "";
  const homolog = campo(dps, "tpAmb") === "2" || campo(inf, "ambGer") === "2";
  const ret = campo(tribMun, "tpRetISSQN");
  const docToma = campo(toma, "CNPJ") || campo(toma, "CPF") || "";
  const consulta = `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFSe ${g(inf, "nNFSe")}</title>
<style>
@page{size:A4;margin:10mm}
body{font:9.5pt Arial,Helvetica,sans-serif;color:#000;margin:0;padding:12px;background:#fff}
.pg{max-width:780px;margin:0 auto;position:relative}
.box{border:1px solid #000;padding:4px 6px}
.grid{display:grid}
.l{font-size:6.5pt;text-transform:uppercase;display:block}
.v{font-weight:bold;display:block;min-height:11pt;overflow-wrap:anywhere}
h2{font-size:8pt;margin:8px 0 2px;text-transform:uppercase;background:#eee;padding:2px 4px;border:1px solid #000}
.marca{position:absolute;top:300px;left:0;right:0;text-align:center;font-size:34pt;color:rgba(200,0,0,.25);transform:rotate(-20deg);font-weight:bold;pointer-events:none}
.barra{display:flex;justify-content:center;padding:8px;background:#eef3f0}
.barra button{font:600 14px system-ui;padding:8px 14px;cursor:pointer}
@media print{.barra{display:none}body{padding:0}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir ou salvar em PDF</button></div>
<div class="pg">
${homolog ? '<div class="marca">SEM VALOR FISCAL<br>PRODUÇÃO RESTRITA</div>' : ""}
${cancelada ? '<div class="marca" style="top:420px">NFS-e CANCELADA</div>' : ""}
<div class="grid" style="grid-template-columns:1.6fr 1fr">
  <div class="box"><b style="font-size:12pt">DANFSe</b><br><span style="font-size:8pt">Documento Auxiliar da NFS-e</span></div>
  <div class="box"><span class="l">Número da NFS-e</span><span class="v" style="font-size:13pt">${g(inf, "nNFSe")}</span></div>
</div>
<div class="box"><span class="l">Chave de acesso</span><span class="v">${chave.replace(/(\d{5})/g, "$1 ").trim()}</span>
  <span style="font-size:7.5pt">Consulte em ${esc(consulta)}</span></div>
<div class="grid" style="grid-template-columns:1fr 1fr 1fr">
  <div class="box"><span class="l">Emissão da DPS</span><span class="v">${fmtData(campo(dps, "dhEmi"))}</span></div>
  <div class="box"><span class="l">Processamento</span><span class="v">${fmtData(campo(inf, "dhProc"))}</span></div>
  <div class="box"><span class="l">Competência</span><span class="v">${g(dps, "dCompet").split("-").reverse().join("/")}</span></div>
</div>
<h2>Prestador</h2>
<div class="grid" style="grid-template-columns:2fr 1fr 1fr">
  <div class="box"><span class="l">Nome / razão social</span><span class="v">${g(emit, "xNome")}</span></div>
  <div class="box"><span class="l">CNPJ</span><span class="v">${fmtDoc(campo(emit, "CNPJ"))}</span></div>
  <div class="box"><span class="l">Inscrição municipal</span><span class="v">${g(emit, "IM")}</span></div>
</div>
<div class="box"><span class="l">Endereço</span><span class="v">${g(ender, "xLgr")}, ${g(ender, "nro")} · ${g(ender, "xBairro")} · ${g(inf, "xLocEmi")}/${g(ender, "UF")} · CEP ${g(ender, "CEP")}</span></div>
<h2>Tomador</h2>
<div class="grid" style="grid-template-columns:2fr 1fr">
  <div class="box"><span class="l">Nome / razão social</span><span class="v">${g(toma, "xNome") || "Não identificado"}</span></div>
  <div class="box"><span class="l">CNPJ / CPF</span><span class="v">${fmtDoc(docToma)}</span></div>
</div>
${tomaEnd ? `<div class="box"><span class="l">Endereço</span><span class="v">${g(tomaEnd, "xLgr")}, ${g(tomaEnd, "nro")} · ${g(tomaEnd, "xBairro")} · CEP ${g(tomaEnd, "CEP")}</span></div>` : ""}
<h2>Serviço</h2>
<div class="grid" style="grid-template-columns:1fr 1fr 1fr">
  <div class="box"><span class="l">Código de tributação nacional</span><span class="v">${g(cServ, "cTribNac")}</span></div>
  <div class="box"><span class="l">Local da prestação</span><span class="v">${g(inf, "xLocPrestacao")}</span></div>
  <div class="box"><span class="l">Município de incidência</span><span class="v">${g(inf, "xLocIncid")}</span></div>
</div>
<div class="box" style="min-height:70px"><span class="l">Descrição</span><span style="white-space:pre-wrap">${g(cServ, "xDescServ")}</span></div>
<h2>Valores</h2>
<div class="grid" style="grid-template-columns:repeat(5,1fr)">
  <div class="box"><span class="l">Valor do serviço</span><span class="v">R$ ${brl(campo(dps, "vServ"))}</span></div>
  <div class="box"><span class="l">Base de cálculo</span><span class="v">${brl(campo(valores, "vBC"))}</span></div>
  <div class="box"><span class="l">Alíquota</span><span class="v">${campo(valores, "pAliqAplic") ? brl(campo(valores, "pAliqAplic")) + " %" : "—"}</span></div>
  <div class="box"><span class="l">ISS ${ret === "1" ? "(não retido)" : "(retido)"}</span><span class="v">${brl(campo(valores, "vISSQN"))}</span></div>
  <div class="box"><span class="l">Valor líquido</span><span class="v">R$ ${brl(campo(valores, "vLiq") || campo(dps, "vServ"))}</span></div>
</div>
${campo(dps, "xInfComp") ? `<h2>Informações complementares</h2><div class="box">${g(dps, "xInfComp")}</div>` : ""}
</div></body></html>`;
}
