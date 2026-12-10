// Etapa 5: DANFSe próprio. Confere o DANFSe montado a partir do XML autorizado da nota 9 (Produção Restrita, tomador
// trocado por dados fictícios) e de variações dele para produção, retenções, campos ausentes e notas canceladas.
// O XML nunca é alterado pelo gerador: as variações abaixo existem só aqui, para cobrir os casos.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, "..");
const require = createRequire(import.meta.url);
const NOTA9 = fs.readFileSync(path.join(AQUI, "fixtures", "nfse-nota9-anonima.xml"), "utf8");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-danfse-"));
let danfseDados, danfseHtml, htmlParaPdf, temNavegador = false;

before(async () => {
  const out = path.join(TMP, "danfse.cjs");
  await build({ stdin: { contents: 'export * from "./src/danfse.js"; export { htmlParaPdf } from "./src/pdf.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".png": "dataurl", ".csv": "text" }, logLevel: "error" });
  ({ danfseDados, danfseHtml, htmlParaPdf } = require(out));
  try { require.resolve("playwright"); temNavegador = fs.existsSync("/opt/pw-browsers") || !!process.env.EMITEJA_CHROMIUM || process.platform === "win32"; } catch {}
});

// ---------- variações do XML (só para teste) ----------
const troca = (xml, de, para) => { assert.ok(xml.includes(de), "trecho não achado: " + de); return xml.replace(de, para); };
const PRODUCAO = troca(NOTA9, "<tpAmb>2</tpAmb>", "<tpAmb>1</tpAmb>");
const COM_FONE = troca(NOTA9, "<prest><CNPJ>11343899000161</CNPJ>", "<prest><CNPJ>11343899000161</CNPJ><fone>9132428603</fone><email>BELEM@BLOISEOLIVEIRA.COM.BR</email>");
const COM_TRIBMUN = troca(NOTA9, "<cTribNac>171901</cTribNac>", "<cTribNac>171901</cTribNac><cTribMun>001</cTribMun>");
const REG_ESP = troca(NOTA9, "<regEspTrib>0</regEspTrib>", "<regEspTrib>6</regEspTrib>");
const SEM_TOMA = NOTA9.replace(/<toma>[\s\S]*?<\/toma>/, "");
// retenções fictícias (valores redondos, só para ver cada campo no lugar certo)
const RETENCOES = troca(troca(troca(NOTA9,
  "<tpRetISSQN>1</tpRetISSQN>", "<tpRetISSQN>2</tpRetISSQN>"),
  "<tpRetPisCofins>0</tpRetPisCofins></piscofins>", "<tpRetPisCofins>3</tpRetPisCofins></piscofins><vRetCP>11.00</vRetCP><vRetIRRF>24.32</vRetIRRF><vRetCSLL>16.21</vRetCSLL>"),
  "<valores><vLiq>1621.00</vLiq></valores>", "<valores><vTotalRet>51.53</vTotalRet><vLiq>1569.47</vLiq></valores>");

const texto = (html) => html.replace(/<style[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("Nota 9: prestador, tomador, competência, serviço, tributos e totais vêm do XML", () => {
  const d = danfseDados(NOTA9);
  assert.equal(d.chave, "150140222113438990001610000000000009261200001TOH64");
  assert.equal(d.cab.municipio, "Município: Belém - PA");
  assert.deepEqual([d.nfse.numero, d.nfse.competencia, d.nfse.dhNfse, d.nfse.nDps, d.nfse.serie], ["9", "08/12/2026", "08/12/2026 11:30:06", "8", "1"]);
  assert.equal(d.prest.doc, "11.343.899/0001-61");
  assert.equal(d.prest.nome, "BLOIS E OLIVEIRA ASSESSORIA CONTABIL LTDA");
  assert.equal(d.prest.ibgeCep, "15.01402 / 66.093-675");
  assert.equal(d.prest.endereco, "AVENIDA ROMULO MAIORANA, 1873, MARCO");
  assert.equal(d.toma.doc, "11.222.333/0001-81");
  assert.equal(d.toma.municipio, "Belo Horizonte / MG");
  assert.equal(d.toma.ibgeCep, "31.06200 / 30.130-000");
  assert.equal(d.serv.codTrib, "17.19.01 / -");
  assert.equal(d.serv.descTrib, "Contabilidade, inclusive serviços técnicos e auxiliares.");
  assert.match(d.serv.descricao, /^SERVIÇOS DE ASSESSORIA CONTÁBIL EXECUTADOS[\s\S]*COMPETÊNCIA 11\/2026\.$/);
  assert.equal(d.fed.descRet, "0 - PIS/COFINS/CSLL Não Retidos");
  assert.equal(d.issqn.retencao, "Não Retido");
  assert.deepEqual([d.ibs.cst, d.ibs.bc, d.ibs.vIbs, d.ibs.vCbs], ["200 / 200052", "1621.00", "1.14", "127.09"]);
  assert.deepEqual([d.tot.vServ, d.tot.liq, d.tot.ibsCbs, d.tot.liqIbsCbs, d.tot.ret], ["1621.00", "1621.00", "128.23", "1621.00", ""]);
});

test("Telefone e e-mail do prestador: só da DPS; o emit (Cadastro Nacional) não completa", () => {
  assert.match(NOTA9, /<emit>[\s\S]*<fone>9132428603<\/fone>/);  // o emit tem, a DPS não
  const d = danfseDados(NOTA9);
  assert.equal(d.prest.fone, ""); assert.equal(d.prest.email, "");
  const t = texto(danfseHtml(NOTA9));
  assert.ok(!t.includes("(91) 3242-8603") && !t.includes("BELEM@"), "telefone/e-mail do emit não podem aparecer");
  const c = danfseDados(COM_FONE);
  assert.equal(c.prest.fone, "(91) 3242-8603"); assert.equal(c.prest.email, "BELEM@BLOISEOLIVEIRA.COM.BR");
});

test("Ambiente: teste mostra SEM VALIDADE JURÍDICA; produção não", () => {
  const t2 = texto(danfseHtml(NOTA9)), t1 = texto(danfseHtml(PRODUCAO));
  assert.match(t2, /NFS-e SEM VALIDADE JURÍDICA/); assert.match(t2, /Tipo de Ambiente: 2/);
  assert.doesNotMatch(t1, /SEM VALIDADE/); assert.match(t1, /Tipo de Ambiente: 1/);
  // o resto do documento é o mesmo
  assert.deepEqual({ ...danfseDados(PRODUCAO), tpAmb: "", cab: null }, { ...danfseDados(NOTA9), tpAmb: "", cab: null });
});

test("Campos ausentes saem com traço; nada é inventado nem calculado sem a tag", () => {
  const html = danfseHtml(NOTA9), t = texto(html);
  assert.doesNotMatch(t, /undefined|NaN|null/);
  // sem IM, sem fone/e-mail, sem BC/alíquota/valor de ISSQN, sem descontos, sem retenções, sem tributos aproximados
  for (const rot of ["Indicador Municipal (Inscrição)", "BC ISSQN", "Alíquota Aplicada", "ISSQN Apurado", "IRRF", "Desconto Incondicionado", "Total das Retenções (ISSQN / Federais)"])
    assert.match(html, new RegExp(`<b>${rot.replace(/[()]/g, "\\$&")}</b><span>-</span>`), rot);
  assert.match(html, /<b>Exclusões e Reduções da Base de Cálculo<\/b><span>-<\/span>/);
  assert.match(t, /Federais: -; Estaduais: -; Municipais: -; Simples Nacional: 0,00 %;/);
  // regime especial "0 - Nenhum" sem imunidade/suspensão: linha omitida, como no oficial
  assert.doesNotMatch(t, /Regime Especial de Tributação/);
  assert.match(texto(danfseHtml(REG_ESP)), /Regime Especial de Tributação do ISSQN Sociedade de Profissionais Tipo de Imunidade do ISSQN -/);
  assert.equal(danfseDados(COM_TRIBMUN).serv.codTrib, "17.19.01 / 001");
});

test("Sem tomador: aviso oficial no lugar do bloco, sem dados de outra pessoa", () => {
  const d = danfseDados(SEM_TOMA), t = texto(danfseHtml(SEM_TOMA));
  assert.equal(d.toma, null);
  assert.match(t, /TOMADOR\/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e/);
  assert.match(t, /DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e/);
  assert.doesNotMatch(t, /TOMADOR FICTICIO/);
});

test("Retenções: cada valor no campo da sua tag", () => {
  const d = danfseDados(RETENCOES);
  assert.equal(d.issqn.retencao, "Retido pelo Tomador");
  assert.deepEqual([d.fed.cp, d.fed.irrf, d.fed.csll], ["11.00", "24.32", "16.21"]);
  assert.equal(d.fed.descRet, "3 - PIS/COFINS/CSLL Retidos");
  assert.deepEqual([d.tot.ret, d.tot.liq], ["51.53", "1569.47"]);
  const html = danfseHtml(RETENCOES);
  assert.match(html, /<b>IRRF<\/b><span>R\$ 24,32<\/span>/);
  assert.match(html, /<b>Total das Retenções \(ISSQN \/ Federais\)<\/b><span>R\$ 51,53<\/span>/);
  assert.match(html, /<b>VALOR LÍQUIDO DA NFS-e<\/b><span>R\$ 1.569,47<\/span>/);
});

test("Cancelada e substituída levam a tarja; a normal não", () => {
  assert.match(danfseHtml(NOTA9, { cancelada: true }), /class="marca">CANCELADA</);
  assert.match(danfseHtml(NOTA9, { substituida: true }), /class="marca">SUBSTITUÍDA</);
  assert.doesNotMatch(danfseHtml(NOTA9), /class="marca"/);
});

test("O gerador não mexe no XML recebido", () => {
  const antes = String(NOTA9);
  danfseHtml(NOTA9); danfseDados(NOTA9, { cancelada: true });
  assert.equal(NOTA9, antes);
});

// ---------- PDF pelo mesmo caminho do programa (src/pdf.js) e conferência campo a campo com o XML ----------
const casos = [["teste (nota 9)", NOTA9], ["produção", PRODUCAO], ["prestador com fone/e-mail", COM_FONE], ["retenções", RETENCOES], ["cTribMun e regime especial", troca(COM_TRIBMUN, "<regEspTrib>0</regEspTrib>", "<regEspTrib>6</regEspTrib>")]];
for (const [nome, xml] of casos) {
  test(`PDF ${nome}: 1 página A4 e todos os campos conferem com o XML`, async (t) => {
    if (!temNavegador) return t.skip("sem navegador para gerar PDF");
    const base = path.join(TMP, nome.replace(/\W+/g, "-"));
    fs.writeFileSync(base + ".xml", xml);
    fs.writeFileSync(base + ".pdf", await htmlParaPdf(danfseHtml(xml)));
    let saida;
    try { saida = execFileSync(process.execPath, [path.join(RAIZ, "scripts", "conferir-danfse.mjs"), base + ".xml", base + ".pdf"], { encoding: "utf8" }); }
    catch (e) { assert.fail("conferência falhou:\n" + String(e.stdout).split("\n").filter((l) => /DIFERENTE|conferem|ATENÇÃO/.test(l)).join("\n")); }
    assert.match(saida, /\*\*(\d+) de \1 campos conferem\.\*\*/);
    assert.doesNotMatch(saida, /ATENÇÃO/);
  });
}

test("PDF da nota cancelada: tarja impressa e 1 página", async (t) => {
  if (!temNavegador) return t.skip("sem navegador para gerar PDF");
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(await htmlParaPdf(danfseHtml(NOTA9, { cancelada: true }))));
  assert.equal(pdf.numPages, 1);
  const itens = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join(" ");
  assert.match(itens, /CANCELADA/);
});
