// DANFE simplificado em HTML para imprimir ou salvar em PDF pelo navegador.
import { campo, } from "./sefaz.js";
import { esc } from "./nfe.js";
import { desfazXml } from "./danfse.js";

const BARS = [11011001100, 11001101100, 11001100110, 10010011000, 10010001100, 10001001100, 10011001000, 10011000100, 10001100100, 11001001000, 11001000100, 11000100100, 10110011100, 10011011100, 10011001110, 10111001100, 10011101100, 10011100110, 11001110010, 11001011100, 11001001110, 11011100100, 11001110100, 11101101110, 11101001100, 11100101100, 11100100110, 11101100100, 11100110100, 11100110010, 11011011000, 11011000110, 11000110110, 10100011000, 10001011000, 10001000110, 10110001000, 10001101000, 10001100010, 11010001000, 11000101000, 11000100010, 10110111000, 10110001110, 10001101110, 10111011000, 10111000110, 10001110110, 11101110110, 11010001110, 11000101110, 11011101000, 11011100010, 11011101110, 11101011000, 11101000110, 11100010110, 11101101000, 11101100010, 11100011010, 11101111010, 11001000010, 11110001010, 10100110000, 10100001100, 10010110000, 10010000110, 10000101100, 10000100110, 10110010000, 10110000100, 10011010000, 10011000010, 10000110100, 10000110010, 11000010010, 11001010000, 11110111010, 11000010100, 10001111010, 10100111100, 10010111100, 10010011110, 10111100100, 10011110100, 10011110010, 11110100100, 11110010100, 11110010010, 11011011110, 11011110110, 11110110110, 10101111000, 10100011110, 10001011110, 10111101000, 10111100010, 11110101000, 11110100010, 10111011110, 10111101110, 11101011110, 11110101110, 11010000100, 11010010000, 11010011100, 1100011101011];

// Code 128 conjunto C (só dígitos, em pares), usado na chave de acesso.
export function code128C(digitos) {
  const vals = [105];
  for (let i = 0; i < digitos.length; i += 2) vals.push(Number(digitos.slice(i, i + 2)));
  let soma = vals[0];
  for (let i = 1; i < vals.length; i++) soma += vals[i] * i;
  vals.push(soma % 103, 106);
  return vals.map((v) => String(BARS[v])).join("");
}

function barcodeSvg(chave) {
  const bits = code128C(chave);
  let x = 0, rects = "";
  for (let i = 0; i < bits.length; ) {
    let j = i; while (j < bits.length && bits[j] === bits[i]) j++;
    if (bits[i] === "1") rects += `<rect x="${x}" y="0" width="${j - i}" height="50"/>`;
    x += j - i; i = j;
  }
  return `<svg viewBox="-10 0 ${x + 20} 50" preserveAspectRatio="none" style="width:100%;height:48px" fill="#000">${rects}</svg>`;
}

const all = (xml, nome) => [...String(xml).matchAll(new RegExp(`<${nome}[\\s>][\\s\\S]*?</${nome}>`, "g"))].map((m) => m[0]);
const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDoc = (d) => d && d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : d && d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : (d || "");
const fmtData = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : "";

// previa: folha montada antes do envio, sem chave nem código de barras (o número aleatório da chave muda na emissão).
export function danfeHtml(nfeProc, { cancelada = false, previa = false } = {}) {
  const g = (bloco, nome) => esc(desfazXml(campo(bloco, nome) || ""));
  const ide = campo(nfeProc, "ide") || "", emit = campo(nfeProc, "emit") || "", dest = campo(nfeProc, "dest") || "";
  const tot = campo(nfeProc, "ICMSTot") || "", prot = campo(nfeProc, "infProt") || "";
  const chave = (String(nfeProc).match(/Id="NFe(\d{44})"/) || [])[1] || "";
  const chaveFmt = chave.replace(/(\d{4})/g, "$1 ").trim();
  const ender = (b, p) => { const e = campo(b, p) || ""; return `${g(e, "xLgr")}, ${g(e, "nro")} ${g(e, "xCpl")} · ${g(e, "xBairro")} · ${g(e, "xMun")}/${g(e, "UF")} · CEP ${g(e, "CEP")}`; };
  const homolog = campo(ide, "tpAmb") === "2";
  const itens = all(nfeProc, "det").map((d) => {
    const p = campo(d, "prod") || "";
    const icms = campo(d, "ICMS") || "";
    const cst = campo(icms, "CSOSN") || ((campo(icms, "orig") || "") + (campo(icms, "CST") || ""));
    return `<tr><td>${g(p, "cProd")}</td><td>${g(p, "xProd")}</td><td>${g(p, "NCM")}</td><td>${esc(cst)}</td><td>${g(p, "CFOP")}</td><td>${g(p, "uCom")}</td><td class="n">${brl(campo(p, "qCom"))}</td><td class="n">${brl(campo(p, "vUnCom"))}</td><td class="n">${brl(campo(p, "vProd"))}</td><td class="n">${brl(campo(icms, "vBC"))}</td><td class="n">${brl(campo(icms, "vICMS"))}</td></tr>`;
  }).join("");
  const docDest = campo(dest, "CNPJ") || campo(dest, "CPF") || "";
  const infCpl = campo(nfeProc, "infCpl");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${previa ? "Prévia da NF-e" : `DANFE ${g(ide, "nNF")}`}</title>
<style>
@page{size:A4;margin:8mm}
body{font:9pt Arial,Helvetica,sans-serif;color:#000;margin:0;padding:12px;background:#fff}
.pg{max-width:780px;margin:0 auto;position:relative}
.box{border:1px solid #000;padding:3px 5px}
.grid{display:grid;gap:0}
.l{font-size:6.5pt;text-transform:uppercase;display:block}
.v{font-size:9pt;font-weight:bold;min-height:11pt;display:block;overflow-wrap:anywhere}
h2{font-size:8pt;margin:8px 0 2px;text-transform:uppercase}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #000;padding:2px 3px;font-size:7.5pt;vertical-align:top}
th{font-size:6.5pt;text-transform:uppercase;font-weight:normal}
td.n{text-align:right;white-space:nowrap}
.marca{position:absolute;top:320px;left:0;right:0;text-align:center;font-size:36pt;color:rgba(200,0,0,.25);transform:rotate(-20deg);pointer-events:none;font-weight:bold}
.barra{display:flex;gap:8px;justify-content:center;padding:8px;background:#eef3f0;font:14px system-ui}
.barra button{font:600 14px system-ui;padding:8px 14px;cursor:pointer}
@media print{.barra{display:none}body{padding:0}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir ou salvar em PDF</button></div>
<div class="pg">
${previa ? '<div class="marca">PRÉVIA<br>NOTA AINDA NÃO ENVIADA</div>' : homolog ? '<div class="marca">SEM VALOR FISCAL<br>HOMOLOGAÇÃO</div>' : ""}
${cancelada ? '<div class="marca" style="top:420px">NOTA CANCELADA</div>' : ""}
<div class="grid" style="grid-template-columns:2.2fr 1fr 2.4fr">
  <div class="box"><span class="v" style="font-size:11pt">${g(emit, "xNome")}</span><span>${ender(emit, "enderEmit")}</span></div>
  <div class="box" style="text-align:center"><b style="font-size:13pt">DANFE</b><br><span style="font-size:7pt">Documento Auxiliar da Nota Fiscal Eletrônica</span><br>
    <span style="font-size:8pt">0 - Entrada<br>1 - Saída <b style="border:1px solid #000;padding:0 4px">${g(ide, "tpNF")}</b></span><br>
    <b>Nº ${String(campo(ide, "nNF") || "").padStart(9, "0").replace(/(\d{3})(\d{3})(\d{3})/, "$1.$2.$3")}</b><br><b>Série ${g(ide, "serie")}</b></div>
  <div class="box">${previa ? "" : barcodeSvg(chave)}<span class="l">Chave de acesso</span><span class="v" style="font-size:8.5pt">${previa ? "Gerada na emissão" : chaveFmt}</span>
    <span style="font-size:7pt">Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal</span></div>
</div>
<div class="grid" style="grid-template-columns:2fr 1.2fr">
  <div class="box"><span class="l">Natureza da operação</span><span class="v">${g(ide, "natOp")}</span></div>
  <div class="box"><span class="l">Protocolo de autorização de uso</span><span class="v">${previa ? "Prévia, ainda não enviada, sem valor fiscal" : `${g(prot, "nProt")} ${fmtData(campo(prot, "dhRecbto"))}`}</span></div>
</div>
<div class="grid" style="grid-template-columns:1fr 1fr 1fr">
  <div class="box"><span class="l">Inscrição estadual</span><span class="v">${g(emit, "IE")}</span></div>
  <div class="box"><span class="l">CNPJ</span><span class="v">${fmtDoc(campo(emit, "CNPJ"))}</span></div>
  <div class="box"><span class="l">Emissão</span><span class="v">${fmtData(campo(ide, "dhEmi"))}</span></div>
</div>
<h2>Destinatário / remetente</h2>
<div class="grid" style="grid-template-columns:2.5fr 1.2fr 1fr">
  <div class="box"><span class="l">Nome / razão social</span><span class="v">${g(dest, "xNome")}</span></div>
  <div class="box"><span class="l">CNPJ / CPF</span><span class="v">${fmtDoc(docDest)}</span></div>
  <div class="box"><span class="l">Inscrição estadual</span><span class="v">${g(dest, "IE")}</span></div>
</div>
<div class="box"><span class="l">Endereço</span><span class="v">${ender(dest, "enderDest")}</span></div>
<h2>Cálculo do imposto</h2>
<div class="grid" style="grid-template-columns:repeat(6,1fr)">
  <div class="box"><span class="l">Base ICMS</span><span class="v">${brl(campo(tot, "vBC"))}</span></div>
  <div class="box"><span class="l">Valor ICMS</span><span class="v">${brl(campo(tot, "vICMS"))}</span></div>
  <div class="box"><span class="l">Valor PIS</span><span class="v">${brl(campo(tot, "vPIS"))}</span></div>
  <div class="box"><span class="l">Valor COFINS</span><span class="v">${brl(campo(tot, "vCOFINS"))}</span></div>
  <div class="box"><span class="l">Total dos produtos</span><span class="v">${brl(campo(tot, "vProd"))}</span></div>
  <div class="box"><span class="l">Total da nota</span><span class="v">${brl(campo(tot, "vNF"))}</span></div>
</div>
<h2>Transportador</h2>
<div class="box"><span class="l">Modalidade do frete</span><span class="v">${({ "0": "0 - Por conta do emitente", "1": "1 - Por conta do destinatário", "9": "9 - Sem ocorrência de transporte" })[campo(nfeProc, "modFrete")] || g(nfeProc, "modFrete")}</span></div>
<h2>Dados dos produtos</h2>
<table><thead><tr><th>Código</th><th>Descrição</th><th>NCM</th><th>CST</th><th>CFOP</th><th>Un</th><th>Qtd</th><th>V. unit</th><th>V. total</th><th>BC ICMS</th><th>V. ICMS</th></tr></thead><tbody>${itens}</tbody></table>
<h2>Dados adicionais</h2>
<div class="box" style="min-height:50px"><span class="l">Informações complementares</span><span>${esc(desfazXml(infCpl || ""))}</span></div>
</div></body></html>`;
}
