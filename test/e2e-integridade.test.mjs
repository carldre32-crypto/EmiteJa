// Etapa 8: revisão final de segurança e integridade, com o programa empacotado e o Emissor Nacional falso.
// - senha e chave privada do certificado nunca gravadas em texto;
// - registros sem conteúdo de nota;
// - dados de uma empresa não saem pela outra;
// - XMLs e assinaturas não mudam com DANFSe, PDF, ZIP, validação, conferência e prévia;
// - nenhuma dessas ações transmite nada.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const SENHA = "S3nha-Unica-Teste-8812";
const TOMA = { doc: "11222333000181", nome: "TOMADOR SIGILOSO DE TESTE LTDA", cMun: "3106200", cep: "30130000", logradouro: "RUA RESERVADA", numero: "77", bairro: "CENTRO", email: "contato@tomador-sigiloso.test" };
const DESC = "DESCRICAO SIGILOSA DO SERVICO PRESTADO";
let srv, prog, URLBASE, TOKEN, BASE, api, idA, idB, nota;

const arquivos = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile()) : [];
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const get = (p) => fetch(`${URLBASE}${p}${p.includes("?") ? "&" : "?"}t=${TOKEN}`);

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(SENHA), senha: SENHA });
  assert.ok(c.ok, c.erro);
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA A", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301",
    logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675" } });
  assert.ok(e.ok, e.erro); idA = e.ativa;
  gov.recebidos = []; gov.modo = "normal"; gov.completa = true;
  const r = await api("/api/nfse/emitir", { empresa: idA, tpAmb: 2, dados: { descricao: DESC, retencao: 1, valor: 500, competencia: "2026-12-01", toma: TOMA } });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  nota = Object.values(await api("/api/notas")).find((n) => n.tipo === "nfse" && n.status === "autorizada");
  await api("/api/empresas/nova", {});
  const b = await api("/api/empresa", { empresa: { cnpj: "33000167000101", razao: "EMPRESA B", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901" } });
  assert.ok(b.ok, b.erro); idB = b.ativa;
  await api("/api/empresas/usar", { id: idA });
});
after(async () => { gov.completa = false; if (prog) prog.kill(); if (srv) srv.close(); });

test("Senha e chave privada do certificado nunca ficam gravadas em texto na pasta de dados", pular, async () => {
  const todos = arquivos(path.join(BASE, "dados"));
  assert.ok(todos.length > 5);
  for (const f of todos) {
    if (/\.pfx$/i.test(f)) continue;                                  // o .pfx é o próprio arquivo cifrado do certificado
    const t = fs.readFileSync(f).toString("latin1");
    assert.ok(!t.includes(SENHA), `senha em ${path.relative(BASE, f)}`);
    assert.ok(!/PRIVATE KEY/.test(t), `chave privada em ${path.relative(BASE, f)}`);
  }
  const est = await api("/api/estado");
  assert.ok(!JSON.stringify(est).includes(SENHA));
});

test("Registros (dados/registros) sem conteúdo de nota: nem tomador, nem descrição, nem XML", pular, async () => {
  const regs = arquivos(path.join(BASE, "dados", "registros"));
  assert.ok(regs.length >= 1);
  const t = regs.map((f) => fs.readFileSync(f, "utf8")).join("\n");
  for (const x of [TOMA.nome, TOMA.doc, TOMA.email, DESC, "<DPS", "<NFSe", SENHA]) assert.ok(!t.includes(x), `registro contém ${x}`);
});

test("Isolamento por empresa: a nota de A não sai pela empresa B, nem com identificador forjado", pular, async () => {
  const pastaA = path.join(BASE, "dados", "empresas", idA), pastaB = path.join(BASE, "dados", "empresas", idB);
  assert.ok(arquivos(pastaA).some((f) => f.endsWith("nfse.xml")));
  assert.ok(!arquivos(pastaB).some((f) => /\.xml$/.test(f)));        // nada da A na pasta da B
  for (const rota of ["/xml/", "/danfe/", "/pdf/", "/zip/"]) assert.equal((await get(`${rota}${nota.chave}?e=${encodeURIComponent(idB)}`)).status, 404, rota);
  assert.equal((await get(`/api/nfse/conferir-ibscbs?chave=${nota.chave}&e=${encodeURIComponent(idB)}`)).status, 404);
  // com a B selecionada, um identificador de empresa forjado não chega à pasta da A
  await api("/api/empresas/usar", { id: idB });
  for (const e of ["../" + idA, "..%2F..%2F" + idA, "x"]) assert.equal((await get(`/xml/${nota.chave}?e=${e}`)).status, 404, e);
  assert.ok(!Object.values(await api("/api/notas")).some((n) => n.chave === nota.chave)); // B não lista notas da A
  await api("/api/empresas/usar", { id: idA });
  // sem o token da sessão, nada sai
  assert.equal((await fetch(`${URLBASE}/xml/${nota.chave}?e=${encodeURIComponent(idA)}`)).status, 403);
});

test("XML e assinaturas imutáveis: DANFSe, PDF, ZIP, validar, conferência e prévia não regravam nada nem transmitem", pular, async () => {
  const dir = arquivos(path.join(BASE, "dados", "empresas", idA)).find((f) => f.endsWith("nfse.xml")).replace(/[\\/]nfse\.xml$/, "");
  const antes = Object.fromEntries(arquivos(dir).filter((f) => !f.endsWith("manifesto.json")).map((f) => [path.basename(f), sha(f)]));
  assert.ok(Object.keys(antes).some((n) => /^dps.*\.xml$/.test(n)) && antes["nfse.xml"]);
  const enviados = gov.recebidos.length;
  const q = `?e=${encodeURIComponent(idA)}`;
  for (const rota of ["/danfe/", "/pdf/", "/zip/", "/xml/"]) assert.equal((await get(`${rota}${nota.chave}${q}`)).status, 200, rota);
  assert.equal((await get(`/api/nfse/conferir-ibscbs?chave=${nota.chave}&e=${encodeURIComponent(idA)}`)).status, 200);
  const v = await api("/api/validar", { empresa: idA, chave: nota.chave });
  assert.ok(v.ok !== false, v.erro);
  await api("/api/nfse/previa-ibscbs", { empresa: idA, tpAmb: 2, dados: { retencao: 1, valor: 500, competencia: "2026-12-01" } });
  const depois = Object.fromEntries(arquivos(dir).filter((f) => !f.endsWith("manifesto.json")).map((f) => [path.basename(f), sha(f)]));
  for (const [n, h] of Object.entries(antes)) assert.equal(depois[n], h, `${n} mudou`);
  assert.deepEqual(Object.keys(depois).filter((n) => !antes[n]).filter((n) => !/^danfse.*\.pdf$/.test(n)), []); // só o PDF guardado é novo
  const nfse = fs.readFileSync(path.join(dir, "nfse.xml"), "utf8");
  const dpsArq = Object.keys(antes).filter((n) => /^dps.*\.xml$/.test(n));
  for (const n of dpsArq) assert.match(fs.readFileSync(path.join(dir, n), "utf8"), /<Signature[\s\S]*<SignatureValue>[^<]+<\/SignatureValue>/);
  assert.match(nfse, /<DPS[\s\S]*<Signature/);                         // a DPS assinada dentro da NFS-e continua lá
  assert.equal(gov.recebidos.length, enviados);                         // nada transmitido
  // o manifesto registra o SHA-256 de cada arquivo, e confere com o disco
  const man = JSON.parse(fs.readFileSync(path.join(dir, "manifesto.json"), "utf8"));
  for (const [n, m] of Object.entries(man)) assert.equal(sha(path.join(dir, n)), m.sha256, `manifesto de ${n}`);
});

test("DPS que o programa empacotado transmitiu (ao simulado) passa no XSD da versão usada", pular, async (t) => {
  const { execFileSync } = await import("node:child_process");
  try { execFileSync("xmllint", ["--version"], { stdio: "ignore" }); } catch { return t.skip("xmllint não instalado"); }
  const os = await import("node:os");
  assert.ok(gov.recebidos.length >= 1);
  for (const { xml } of gov.recebidos) {
    const versao = (xml.match(/<DPS[^>]*versao="([\d.]+)"/) || [])[1];
    const pasta = versao === "1.02" ? "1.02-acbr" : /<IBSCBS>(?:<cIndOp>\d+<\/cIndOp>)?<indDest>/.test(xml) ? "1.01-20261020" : "1.01-20261124";
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dps-e2e-")), "dps.xml");
    fs.writeFileSync(f, xml.startsWith("<?xml") ? xml : '<?xml version="1.0" encoding="UTF-8"?>' + xml);
    try { execFileSync("xmllint", ["--noout", "--schema", path.join(path.dirname(new URL(import.meta.url).pathname), "..", "scripts", "xsd", pasta, `DPS_v${versao}.xsd`), f], { stdio: "pipe" }); }
    catch (e) { assert.fail(`DPS ${versao} (${pasta}) inválida: ${String(e.stderr).split("\n").find((l) => /error/.test(l))}`); }
    assert.match(xml, /<Signature[\s\S]*<SignatureValue>/);
  }
});
