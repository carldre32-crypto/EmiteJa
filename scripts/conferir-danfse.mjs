// Conferência automática DANFSe × XML: lê o texto do PDF (posição de cada rótulo e do valor logo abaixo)
// e compara com as tags do XML, lidas aqui de forma independente do gerador, pelo caminho da tabela 2.4.5 da NT 008/2026.
// Uso: node scripts/conferir-danfse.mjs nota.xml danfse.pdf [relatorio.md]
import { readFileSync, writeFileSync } from "node:fs";
import { getDocumentProxy } from "unpdf";

const [xmlPath, pdfPath, mdPath] = process.argv.slice(2);
const xml = readFileSync(xmlPath, "utf8");

// Caminho a partir de <infNFSe>, um nível por vez (primeira ocorrência dentro do pai, como na ordem do XSD).
const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function at(path) {
  let cur = xml;
  for (const n of ("infNFSe/" + path).split("/")) {
    const m = cur.match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`));
    if (!m) return "";
    cur = m[1];
  }
  return ent(cur).trim();
}
const D = "DPS/infDPS/";
const IBGE = new Map(readFileSync(new URL("../assets/municipios-ibge.csv", import.meta.url), "utf8").split(/\r?\n/).filter(Boolean).map((l) => { const [c, n, u] = l.split(";"); return [c, [n, u]]; }));
const n2 = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const R = (v) => (v === "" ? "-" : "R$ " + n2(v));
const P = (v) => (v === "" ? "-" : n2(v) + " %");
const ibgeF = (c) => c.replace(/^(\d{2})(\d{5})$/, "$1.$2");
const RET_PC = { 0: "PIS/COFINS/CSLL Não Retidos", 1: "PIS/COFINS Retido", 2: "PIS/COFINS Não Retido", 3: "PIS/COFINS/CSLL Retidos", 4: "PIS/COFINS Retidos, CSLL Não Retido", 5: "PIS Retido, COFINS/CSLL Não Retido", 6: "COFINS Retido, PIS/CSLL Não Retido", 7: "PIS Não Retido, COFINS/CSLL Retidos", 8: "PIS/COFINS Não Retidos, CSLL Retido", 9: "COFINS Não Retido, PIS/CSLL Retidos" };
// Campo composto "a / b / c": traço único quando nenhuma parte existe no XML (grupo inteiro ausente).
const J = (...ps) => (ps.every((p) => p === "" || p === "-") ? "-" : ps.map((p) => (p === "" ? "-" : p)).join(" / "));
const norm = (v) => v.replace(/\s+/g, " ").trim();
const T = (v) => (v === "" ? "-" : v);
const dh = (v) => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)} ${v.slice(11, 19)}` : "-");
const dt = (v) => (v ? v.split("-").reverse().join("/") : "-");
const cnpj = (v) => v.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const cepF = (v) => v.replace(/^(\d{2})(\d{3})(\d{3})$/, "$1.$2-$3");
const tel = (v) => (v ? `(${v.slice(0, 2)}) ${v.slice(2, -4)}-${v.slice(-4)}` : "-");
const ufCod = (c) => (c ? (IBGE.get(c) || [, "?"])[1] : "-");
const tab = (t, v) => (v === "" ? "-" : t[v] ?? v);
const sum = (...vs) => { const ok = vs.filter((v) => v !== ""); return ok.length ? R(ok.reduce((a, v) => a + Number(v), 0).toFixed(2)) : "-"; };

// [bloco do PDF, rótulo no PDF, tags do XML, valor esperado]
const pre = "PRESTADOR / FORNECEDOR", tom = "TOMADOR / ADQUIRENTE", srv = "SERVIÇO PRESTADO", iss = "TRIBUTAÇÃO MUNICIPAL (ISSQN)", fed = "TRIBUTAÇÃO FEDERAL (EXCETO CBS)", ibs = "TRIBUTAÇÃO IBS/CBS", tot = "VALOR TOTAL DA NFS-e";
const nf = "IBSCBS/";
const C = [
  [null, "CHAVE DE ACESSO DA NFS-e", "infNFSe@Id (sem \"NFS\")", (xml.match(/Id="NFS(\w{50})"/) || [])[1]],
  [null, "NÚMERO DA NFS-e", "nNFSe", T(at("nNFSe"))],
  [null, "COMPETÊNCIA DA NFS-e", D + "dCompet", dt(at(D + "dCompet"))],
  [null, "DATA E HORA DA EMISSÃO DA NFS-e", "dhProc", dh(at("dhProc"))],
  [null, "NÚMERO DA DPS", D + "nDPS", T(at(D + "nDPS"))],
  [null, "SÉRIE DA DPS", D + "serie", T(at(D + "serie"))],
  [null, "DATA E HORA DA EMISSÃO DA DPS", D + "dhEmi", dh(at(D + "dhEmi"))],
  [null, "EMITENTE DA NFS-e", D + "tpEmit", tab({ 1: "Prestador", 2: "Tomador", 3: "Intermediário" }, at(D + "tpEmit"))],
  [null, "SITUAÇÃO DA NFS-e", "cStat", tab({ 100: "NFS-e Gerada", 101: "NFS-e de Substituição Gerada", 103: "NFS-e Avulsa", 107: "NFS-e MEI" }, at("cStat"))],
  [null, "FINALIDADE", D + "finNFSe", tab({ 0: "NFS-e regular", 1: "NFS-e de crédito", 2: "NFS-e de débito" }, at(D + "finNFSe"))],
  [pre, "CNPJ / CPF / NIF", D + "prest/CNPJ", cnpj(at(D + "prest/CNPJ"))],
  [pre, "Indicador Municipal (Inscrição)", D + "prest/IM", T(at(D + "prest/IM"))],
  [pre, "Telefone", D + "prest/fone", tel(at(D + "prest/fone"))],
  [pre, "Nome / Nome Empresarial", "emit/xNome (prest/xNome ausente)", T(at(D + "prest/xNome") || at("emit/xNome"))],
  [pre, "Município / Sigla UF", "emit/enderNac/cMun + UF", `${at("xLocEmi")} / ${at("emit/enderNac/UF")}`],
  [pre, "Código IBGE / CEP", "emit/enderNac/cMun + CEP", `${ibgeF(at("emit/enderNac/cMun"))} / ${cepF(at("emit/enderNac/CEP"))}`],
  [pre, "Endereço", "emit/enderNac/xLgr, nro, xCpl, xBairro", ["xLgr", "nro", "xCpl", "xBairro"].map((k) => at("emit/enderNac/" + k)).filter(Boolean).join(", ")],
  [pre, "E-mail", D + "prest/email", T(at(D + "prest/email"))],
  [pre, "Simples Nacional na Data de Competência", D + "prest/regTrib/opSimpNac", ({ 1: "Não Optante", 2: "Optante - Microempreendedor Individual (MEI)", 3: "Optante - Microempresa ou Empresa de ..." })[at(D + "prest/regTrib/opSimpNac")] || "-"],
  [pre, "Regime de Apuração Tributária pelo SN", D + "prest/regTrib/regApTribSN", ({ 1: "Regime de apuração dos tributos federais e municipal pelo Simples Nacional" })[at(D + "prest/regTrib/regApTribSN")] || at(D + "prest/regTrib/regApTribSN")],
  [tom, "CNPJ / CPF / NIF", D + "toma/CNPJ", cnpj(at(D + "toma/CNPJ") || at(D + "toma/CPF"))],
  [tom, "Indicador Municipal (Inscrição)", D + "toma/IM", T(at(D + "toma/IM"))],
  [tom, "Telefone", D + "toma/fone", at(D + "toma/fone") ? tel(at(D + "toma/fone")) : "-"],
  [tom, "Nome / Nome Empresarial", D + "toma/xNome", T(at(D + "toma/xNome"))],
  [tom, "Município / Sigla UF", D + "toma/end/endNac/cMun (tabela IBGE)", (IBGE.get(at(D + "toma/end/endNac/cMun")) || ["?", "?"]).join(" / ")],
  [tom, "Código IBGE / CEP", D + "toma/end/endNac/cMun + CEP", `${ibgeF(at(D + "toma/end/endNac/cMun"))} / ${cepF(at(D + "toma/end/endNac/CEP"))}`],
  [tom, "Endereço", D + "toma/end/xLgr, nro, xCpl, xBairro", ["xLgr", "nro", "xCpl", "xBairro"].map((k) => at(D + "toma/end/" + k)).filter(Boolean).join(", ")],
  [tom, "E-mail", D + "toma/email", T(at(D + "toma/email"))],
  [srv, "Código de Tributação Nacional/Municipal", D + "serv/cServ/cTribNac + cTribMun", at(D + "serv/cServ/cTribNac").replace(/^(\d{2})(\d{2})(\d{2})$/, "$1.$2.$3") + " / " + T(at(D + "serv/cServ/cTribMun"))],
  [srv, "Código da NBS", D + "serv/cServ/cNBS", T(at(D + "serv/cServ/cNBS").replace(/^(\d)(\d{4})(\d{2})(\d{2})$/, "$1.$2.$3.$4"))],
  [srv, "Local da Prestação / Sigla UF / País", "xLocPrestacao + " + D + "serv/locPrest/cLocPrestacao + cPaisPrestacao", `${at("xLocPrestacao")} / ${ufCod(at(D + "serv/locPrest/cLocPrestacao"))} / ${T(at(D + "serv/locPrest/cPaisPrestacao"))}`],
  [srv, "(sem rótulo)", "xTribMun ou xTribNac", at("xTribMun") || at("xTribNac")],
  [srv, "Descrição do Serviço", D + "serv/cServ/xDescServ (texto inteiro, todas as linhas)", norm(at(D + "serv/cServ/xDescServ"))],
  [iss, "Tipo de Tributação do ISSQN", D + "valores/trib/tribMun/tribISSQN", tab({ 1: "Operação Tributável", 2: "Imunidade", 3: "Exportação de serviço", 4: "Não Incidência" }, at(D + "valores/trib/tribMun/tribISSQN"))],
  [iss, "Município / Sigla UF / País de Incidência do ISSQN", "xLocIncid + cLocIncid + cPaisResult", `${at("xLocIncid")} / ${ufCod(at("cLocIncid"))} / ${T(at(D + "valores/trib/tribMun/cPaisResult"))}`],
  [iss, "Regime Especial de Tributação do ISSQN", D + "prest/regTrib/regEspTrib", // regEspTrib 0 (Nenhum) sem imunidade/suspensão: o oficial não imprime a linha
    ["", "0"].includes(at(D + "prest/regTrib/regEspTrib")) && !at(D + "valores/trib/tribMun/tpImunidade") && !at(D + "valores/trib/tribMun/exigSusp/tpSusp") ? "(rótulo não encontrado)" : tab({ 0: "Nenhum", 1: "Ato Cooperado (Cooperativa)", 2: "Estimativa", 3: "Microempresa Municipal", 4: "Notário ou Registrador", 5: "Profissional Autônomo", 6: "Sociedade de Profissionais", 9: "Outros" }, at(D + "prest/regTrib/regEspTrib"))],
  [iss, "BC ISSQN", "valores/vBC", R(at("valores/vBC"))],
  [iss, "Alíquota Aplicada", "valores/pAliqAplic", P(at("valores/pAliqAplic"))],
  [iss, "Retenção do ISSQN", D + "valores/trib/tribMun/tpRetISSQN", tab({ 1: "Não Retido", 2: "Retido pelo Tomador", 3: "Retido pelo Intermediário" }, at(D + "valores/trib/tribMun/tpRetISSQN"))],
  [iss, "ISSQN Apurado", "valores/vISSQN", R(at("valores/vISSQN"))],
  [fed, "IRRF", D + "valores/trib/tribFed/vRetIRRF", R(at(D + "valores/trib/tribFed/vRetIRRF"))],
  [fed, "Contribuição Previdenciária - Retida", D + "valores/trib/tribFed/vRetCP", R(at(D + "valores/trib/tribFed/vRetCP"))],
  [fed, "Contribuições Sociais - Retidas", D + "valores/trib/tribFed/vRetCSLL", R(at(D + "valores/trib/tribFed/vRetCSLL"))],
  [fed, "PIS - Débito Apuração Própria", D + "valores/trib/tribFed/piscofins/vPis", R(at(D + "valores/trib/tribFed/piscofins/vPis"))],
  [fed, "COFINS - Débito Apuração Própria", D + "valores/trib/tribFed/piscofins/vCofins", R(at(D + "valores/trib/tribFed/piscofins/vCofins"))],
  [fed, "Descrição Contrib. Sociais - Retidas", D + "valores/trib/tribFed/piscofins/tpRetPisCofins", ((c) => (c === "" ? "-" : RET_PC[c] ? `${c} - ${RET_PC[c]}` : c))(at(D + "valores/trib/tribFed/piscofins/tpRetPisCofins"))],
  [ibs, "CST / cClassTrib", D + "IBSCBS/valores/trib/CST + cClassTrib", J(at(D + "IBSCBS/valores/trib/CST"), at(D + "IBSCBS/valores/trib/cClassTrib"))],
  [ibs, "Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF", D + "IBSCBS/cIndOp + IBSCBS/cLocalidadeIncid + xLocalidadeIncid", J(at(D + "IBSCBS/cIndOp"), at(nf + "cLocalidadeIncid"), at(nf + "xLocalidadeIncid"), ufCod(at(nf + "cLocalidadeIncid")))],
  [ibs, "Exclusões e Reduções da Base de Cálculo", "vDescIncond + vCalcReeRepRes + vISSQN + vPis + vCofins", sum(at(D + "valores/vDescCondIncond/vDescIncond"), at(nf + "valores/vCalcReeRepRes"), at("valores/vISSQN"), at(D + "valores/trib/tribFed/piscofins/vPis"), at(D + "valores/trib/tribFed/piscofins/vCofins"))],
  [ibs, "Base de Cálculo Após Exclusões e Reduções", "IBSCBS/valores/vBC", R(at(nf + "valores/vBC"))],
  [ibs, "Red. Alíquota IBS / Red. Alíquota CBS", "IBSCBS/valores/uf/pRedAliqUF + mun/pRedAliqMun + fed/pRedAliqCBS", J(...[at(nf + "valores/uf/pRedAliqUF"), at(nf + "valores/mun/pRedAliqMun"), at(nf + "valores/fed/pRedAliqCBS")].map(P))],
  [ibs, "Alíquota - IBS UF / IBS Mun", "IBSCBS/valores/uf/pIBSUF + mun/pIBSMun", J(...[at(nf + "valores/uf/pIBSUF"), at(nf + "valores/mun/pIBSMun")].map(P))],
  [ibs, "Alíq. Efetiva Municipal - IBS", "IBSCBS/valores/mun/pAliqEfetMun", P(at(nf + "valores/mun/pAliqEfetMun"))],
  [ibs, "Valor Apurado Municipal - IBS", "IBSCBS/totCIBS/gIBS/gIBSMunTot/vIBSMun", R(at(nf + "totCIBS/gIBS/gIBSMunTot/vIBSMun"))],
  [ibs, "Alíq. Efetiva Estadual - IBS", "IBSCBS/valores/uf/pAliqEfetUF", P(at(nf + "valores/uf/pAliqEfetUF"))],
  [ibs, "Valor Apurado Estadual - IBS", "IBSCBS/totCIBS/gIBS/gIBSUFTot/vIBSUF", R(at(nf + "totCIBS/gIBS/gIBSUFTot/vIBSUF"))],
  [ibs, "Valor Total Apurado - IBS", "IBSCBS/totCIBS/gIBS/vIBSTot", R(at(nf + "totCIBS/gIBS/vIBSTot"))],
  [ibs, "Alíquota - CBS", "IBSCBS/valores/fed/pCBS", P(at(nf + "valores/fed/pCBS"))],
  [ibs, "Alíquota Efetiva - CBS", "IBSCBS/valores/fed/pAliqEfetCBS", P(at(nf + "valores/fed/pAliqEfetCBS"))],
  [ibs, "Valor Total Apurado - CBS", "IBSCBS/totCIBS/gCBS/vCBS", R(at(nf + "totCIBS/gCBS/vCBS"))],
  [tot, "VALOR DA OPERAÇÃO / SERVIÇO", D + "valores/vServPrest/vServ", R(at(D + "valores/vServPrest/vServ"))],
  [tot, "Desconto Incondicionado", D + "valores/vDescCondIncond/vDescIncond", R(at(D + "valores/vDescCondIncond/vDescIncond"))],
  [tot, "Desconto Condicionado", D + "valores/vDescCondIncond/vDescCond", R(at(D + "valores/vDescCondIncond/vDescCond"))],
  [tot, "Total das Retenções (ISSQN / Federais)", "valores/vTotalRet", R(at("valores/vTotalRet"))],
  [tot, "VALOR LÍQUIDO DA NFS-e", "valores/vLiq", R(at("valores/vLiq"))],
  [tot, "Total do IBS/CBS", "IBSCBS/totCIBS/gIBS/vIBSTot + gCBS/vCBS", sum(at(nf + "totCIBS/gIBS/vIBSTot"), at(nf + "totCIBS/gCBS/vCBS"))],
  [tot, "VALOR LÍQUIDO DA NFS-e + IBS/CBS", "IBSCBS/totCIBS/vTotNF", R(at(nf + "totCIBS/vTotNF"))],
];

// Texto do PDF com posição
const pdf = await getDocumentProxy(new Uint8Array(readFileSync(pdfPath)));
if (pdf.numPages !== 1) console.log("ATENÇÃO: o PDF tem", pdf.numPages, "páginas");
const pg = await pdf.getPage(1);
const vp = pg.getViewport({ scale: 1 });
const itens = (await pg.getTextContent()).items.filter((i) => i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
const blocos = [pre, tom, "DESTINAT", "INTERMEDI", srv, iss, fed, ibs, tot, "INFORMAÇÕES COMPLEMENTARES"].map((b) => (itens.find((i) => i.s.startsWith(b)) || {}).y).filter((y) => y !== undefined);
const limites = (b) => { if (!b) return [9e9, Math.max(...blocos)]; const y = itens.find((i) => i.s === b)?.y; return [y + 2, Math.max(-1, ...blocos.filter((z) => z < y - 1))]; };
function lido(bloco, rot) {
  const [top, bot] = limites(bloco);
  if (rot === "(sem rótulo)") { const r = itens.find((i) => i.s === "Código da NBS"); return itens.filter((i) => i.y < r.y - 9 && i.y > r.y - 18).map((i) => i.s).join(" "); }
  const r = itens.find((i) => i.s === rot && i.y <= top && i.y > bot);
  if (!r) return "(rótulo não encontrado)";
  // Descrição: todas as linhas abaixo do rótulo até o bloco seguinte (o texto quebra em várias linhas).
  if (rot === "Descrição do Serviço") return norm(itens.filter((i) => i.y < r.y - 2 && i.y > bot + 4).sort((a, b) => b.y - a.y || a.x - b.x).map((i) => i.s).join(" ")) || "(vazio)";
  return itens.filter((i) => Math.abs(i.x - r.x) < 2 && i.y < r.y - 2 && i.y > r.y - 10).map((i) => i.s).join(" ") || "(vazio)";
}

const linhas = [];
let ok = 0;
for (const [b, rot, tags, esp] of C) {
  const v = lido(b, rot), igual = v === esp;
  if (igual) ok++;
  linhas.push(`| ${b || "IDENTIFICAÇÃO DA NFS-e"} | ${rot} | \`${tags}\` | ${esp} | ${v} | ${igual ? "OK" : "**DIFERENTE**"} |`);
}
const texto = itens.map((i) => i.s).join("\n");
const extras = [
  ["Cabeçalho (tpAmb=" + at(D + "tpAmb") + ")", "NFS-e SEM VALIDADE JURÍDICA", at(D + "tpAmb") === "2" ? texto.includes("NFS-e SEM VALIDADE JURÍDICA") : !texto.includes("SEM VALIDADE JURÍDICA")],
  ["Cabeçalho", `Município: ${at("xLocEmi")} - ${at("emit/enderNac/UF")}`, texto.includes(`Município: ${at("xLocEmi")} - ${at("emit/enderNac/UF")}`)],
  ["Cabeçalho", "Ambiente Gerador: " + at("ambGer"), texto.includes("Ambiente Gerador: " + at("ambGer"))],
  ["Cabeçalho", "Tipo de Ambiente: " + at(D + "tpAmb"), texto.includes("Tipo de Ambiente: " + at(D + "tpAmb"))],
  ["Canhoto", `${at("nNFSe")} / ${(xml.match(/Id="NFS(\w{50})"/) || [])[1]}`, texto.includes(`${at("nNFSe")} / ${(xml.match(/Id="NFS(\w{50})"/) || [])[1]}`)],
  ["Página", "1 página, A4 retrato", pdf.numPages === 1 && Math.round(vp.width) === 595 && Math.round(vp.height) === 842],
];
for (const [o, e, b] of extras) { if (b) ok++; linhas.push(`| ${o} | — | — | ${e} | ${b ? "presente" : "ausente"} | ${b ? "OK" : "**DIFERENTE**"} |`); }
const total = C.length + extras.length;
const md = `| Bloco | Campo no PDF | Tag(s) do XML | Esperado (XML) | Lido no PDF | Resultado |\n|---|---|---|---|---|---|\n${linhas.join("\n")}\n\n**${ok} de ${total} campos conferem.**\n`;
console.log(md);
if (mdPath) writeFileSync(mdPath, md);
process.exitCode = ok === total ? 0 : 1;
