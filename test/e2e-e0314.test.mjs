// Ponta a ponta do E0314 em produção, com o programa empacotado (programa/emiteja.cjs) e um Emissor Nacional FALSO
// no próprio computador (EMITEJA_SEFIN_SIMULADO). Nada sai para a internet; nenhuma NFS-e real é transmitida.
// Recusa E0314 -> fecha e reabre a tela -> o cartão volta com o mesmo pedido e prazo -> confirma -> autoriza.
// Também: pedido cancelado, vencido, falha local antes de transmitir e envio sem resposta.
// Usa o programa empacotado: "npm run testar" já roda o build antes. Precisa do Playwright (já instalado no ambiente de desenvolvimento; sem ele o teste é pulado).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import forge from "node-forge";

const require = createRequire(import.meta.url);
let chromium = null;
try { ({ chromium } = require("playwright")); } catch { /* sem navegador: pula */ }
const PROGRAMA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "programa", "emiteja.cjs");
const CNPJ = "11343899000161";

// ---------- Emissor Nacional falso ----------
const gov = { recebidos: [], modo: "normal" };
function emissorFalso() {
  const s = http.createServer((req, res) => {
    let corpo = ""; req.on("data", (d) => (corpo += d));
    req.on("end", () => {
      if (req.method === "POST" && /\/nfse$/.test(req.url)) {
        const xml = zlib.gunzipSync(Buffer.from(JSON.parse(corpo).dpsXmlGZipB64, "base64")).toString("utf8");
        gov.recebidos.push({ url: req.url, xml });
        if (gov.modo === "cair") { req.socket.destroy(); return; }         // recebeu e não respondeu
        if (/<cTribMun>/.test(xml)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ erros: [{ Codigo: "E0314", Descricao: "Código de tributação municipal não cadastrado para o município" }] }));
        }
        const n = gov.recebidos.length;
        const chave = ("1501402" + "2" + CNPJ + String(n).padStart(13, "0") + "261200001TESTE").slice(0, 50).padEnd(50, "0");
        const nfse = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><cStat>100</cStat></infNFSe></NFSe>`;
        res.writeHead(201, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ chaveAcesso: chave, nfseXmlGZipB64: zlib.gzipSync(nfse).toString("base64"), alertas: [] }));
      }
      res.writeHead(404); res.end("{}");
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s)));
}

// ---------- certificado de teste (autoassinado, só para assinar o XML localmente) ----------
function pfxDeTeste() {
  const k = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "01";
  c.validity.notBefore = new Date(); c.validity.notAfter = new Date(Date.now() + 86400000);
  const nome = [{ name: "commonName", value: `EMPRESA DE TESTE:${CNPJ}` }];
  c.setSubject(nome); c.setIssuer(nome); c.sign(k.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], "teste", { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary").toString("base64");
}

// ---------- programa ----------
let srv, prog, URLBASE, TOKEN, BASE, ativa, nav;
const api = async (p, body) => {
  const r = await fetch(URLBASE + p, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", "X-EmiteJa-Token": TOKEN }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, ...j };
};
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", valor: 1621, competencia: "2026-12-08", cNBS: "113022100",
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" } };
const emitir = () => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 1, confirmarProducao: true, dados: DADOS });
const notasArq = () => path.join(BASE, "dados", "empresas", ativa, "notas.json");
const editarNota = (chave, fn) => { const l = JSON.parse(fs.readFileSync(notasArq(), "utf8")); fn(l.find((n) => n.chave === chave && n.confirmacao)); fs.writeFileSync(notasArq(), JSON.stringify(l)); };

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  BASE = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-e2e-"));
  prog = spawn(process.execPath, [PROGRAMA], { env: { ...process.env, EMITEJA_BASE: BASE, EMITEJA_NAO_ABRIR: "1", EMITEJA_PORTA: String(20000 + Math.floor(Math.random() * 20000)),
    EMITEJA_SEFIN_SIMULADO: `http://127.0.0.1:${srv.address().port}` }, stdio: ["ignore", "pipe", "pipe"] });
  const url = await new Promise((ok, falha) => {
    let s = ""; prog.stdout.on("data", (d) => { s += d; const m = s.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/); if (m) ok(m[0]); });
    prog.on("exit", (c) => falha(new Error("programa saiu: " + c + " " + s)));
  });
  URLBASE = url.replace(/\/\?t=.*/, ""); TOKEN = url.split("t=")[1];
  ativa = (await api("/api/estado")).ativa;
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro);
  ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, cTribNac: "171901", cTribMun: "001", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" } });
  assert.ok(e.ok, e.erro);
  ativa = e.ativa;
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

// Abre a tela do zero (como fechar e abrir o navegador), vai a Notas emitidas e abre o cartão da nota recusada.
async function cartaoNaTela(id) {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-hist"]');
  await pg.locator("#h-body tr").first().waitFor().catch(() => {});
  await pg.click(`button[data-ver-pedido="${id}"]`, { timeout: 10000 });
  const card = pg.locator(`#h-cancel [data-pedido="${id}"]`);
  await card.waitFor();
  return { pg, erros, validoAte: await card.getAttribute("data-valido-ate"), estado: await pg.locator("#h-cancel .confirm").getAttribute("data-estado") };
}

test("E0314 em produção: recusa, cartão recuperado depois de fechar a tela, confirmação única e autorização", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r = await emitir();
  assert.equal(r.status, "rejeitada", r.erro || r.motivo);
  assert.equal(r.confirmacao.estado, "pendente");
  assert.equal(gov.recebidos.length, 1);                       // parou: não reenviou sozinho
  assert.match(gov.recebidos[0].xml, /<cTribMun>001<\/cTribMun>/);
  const id = r.confirmacao.id;

  // fecha e reabre a tela duas vezes: mesmo pedido, mesmo prazo, nenhuma DPS nova
  for (let i = 0; i < 2; i++) {
    const t = await cartaoNaTela(id);
    assert.equal(t.validoAte, r.confirmacao.validoAte); assert.equal(t.estado, "pendente"); assert.deepEqual(t.erros, []);
    await t.pg.close();
  }
  assert.equal(gov.recebidos.length, 1);

  // confirma pela tela, com duplo clique
  const t = await cartaoNaTela(id);
  await t.pg.check('#h-cancel .confirm input[type="checkbox"]');
  await t.pg.dblclick("#h-cancel .confirm button.prod");
  await t.pg.locator("#h-cancel .result.ok").waitFor({ timeout: 20000 });
  await t.pg.close();
  assert.equal(gov.recebidos.length, 2);                       // um só reenvio
  assert.doesNotMatch(gov.recebidos[1].xml, /<cTribMun>/);
  // mesmo conteúdo fiscal, só sem o código municipal
  const sem = (x) => x.replace(/<cTribMun>001<\/cTribMun>/, "").replace(/Id="[^"]*"/, "").replace(/<dhEmi>[^<]*/, "").replace(/<nDPS>[^<]*/, "").replace(/<Signature[\s\S]*<\/Signature>/, "");
  assert.equal(sem(gov.recebidos[1].xml), sem(gov.recebidos[0].xml));

  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "consumida"); assert.equal(v.confirmacao.resultado.status, "autorizada");
  const de_novo = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(de_novo.ok, false); assert.match(de_novo.erro, /já foi usada/);
  assert.equal(gov.recebidos.length, 2);
  const t2 = await cartaoNaTela(id); assert.equal(t2.estado, "consumida"); await t2.pg.close();
});

test("Pedido cancelado pela tela não permite reenvio", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const { confirmacao: { id } } = await emitir();
  const t = await cartaoNaTela(id);
  await t.pg.click("#h-cancel .confirm button:not(.prod)");
  await t.pg.locator('#h-cancel [data-estado="cancelada"]').waitFor();
  await t.pg.close();
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /interrompida/);
  assert.equal(gov.recebidos.length, 1);
});

test("Pedido vencido não permite reenvio e a tela mostra que venceu", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  editarNota(r0.chave, (n) => { n.confirmacao.validoAte = new Date(Date.now() - 60000).toISOString(); });
  const t = await cartaoNaTela(id); assert.equal(t.estado, "expirada"); await t.pg.close();
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /venceu/);
  assert.equal(gov.recebidos.length, 1);
});

test("Falha local antes de transmitir não gasta a confirmação", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  // uma nota de produção com situação incerta impede reservar número (falha local, antes do envio)
  const l = JSON.parse(fs.readFileSync(notasArq(), "utf8"));
  l.unshift({ chave: "DPS-INCERTA", tipo: "nfse", tpAmb: 1, serie: 1, numero: 999, status: "pendente", competencia: "2026-12", dhEmi: new Date().toISOString() });
  fs.writeFileSync(notasArq(), JSON.stringify(l));
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /situação incerta/);
  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "pendente"); assert.match(v.confirmacao.ultimaFalhaLocal.motivo, /situação incerta/);
  assert.equal(gov.recebidos.length, 1);
  // resolvida a pendência, a mesma confirmação ainda vale
  fs.writeFileSync(notasArq(), JSON.stringify(JSON.parse(fs.readFileSync(notasArq(), "utf8")).filter((n) => n.chave !== "DPS-INCERTA")));
  const ok = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(ok.status, "autorizada", ok.erro);
  assert.equal(gov.recebidos.length, 2);
});

test("Envio sem resposta: confirmação fica em transmissão iniciada e não há reenvio", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  gov.modo = "cair";
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.status, "pendente"); assert.match(r.mensagem, /Consultar/);
  assert.equal(gov.recebidos.length, 2);
  gov.modo = "normal";
  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "transmissao_iniciada");
  const de_novo = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(de_novo.ok, false); assert.match(de_novo.erro, /Não reenvie/);
  assert.equal(gov.recebidos.length, 2);
  // a tentativa sem resposta ficou registrada com o XML
  const nova = JSON.parse(fs.readFileSync(notasArq(), "utf8")).find((n) => n.chave === v.confirmacao.novaNota);
  assert.equal(nova.tentativas.at(-1).resultado, "sem_resposta"); assert.ok(nova.tentativas.at(-1).arquivo);
});
