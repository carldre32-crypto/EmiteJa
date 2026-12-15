// O Emissor Nacional simulado só liga em teste explícito: EMITEJA_MODO_TESTE=1, endereço http://127.0.0.1:<porta>
// e pasta de dados dentro da pasta temporária. Qualquer outra combinação é recusada, e o programa não abre.
import { test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { configSimulado } from "../src/simulado.js";
import * as nfse from "../src/nfse.js";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-sim-"));
const ok = { EMITEJA_MODO_TESTE: "1", EMITEJA_SEFIN_SIMULADO: "http://127.0.0.1:5000" };

test("Sem a variável, nada muda", () => {
  assert.equal(configSimulado({}, TMP), null);
  assert.equal(configSimulado({ EMITEJA_MODO_TESTE: "1" }, TMP), null);
  assert.equal(configSimulado({ EMITEJA_SEFIN_SIMULADO: "" }, TMP), null);
});

test("Configuração completa liga o simulado", () => {
  assert.deepEqual(configSimulado(ok, TMP), { origin: "http://127.0.0.1:5000" });
  assert.deepEqual(configSimulado({ ...ok, EMITEJA_SEFIN_SIMULADO: "http://127.0.0.1:5000/" }, TMP), { origin: "http://127.0.0.1:5000" });
});

test("Sem modo de teste explícito: recusado", () => {
  for (const m of [undefined, "", "0", "true", "sim", " 1"]) {
    assert.throws(() => configSimulado({ ...ok, EMITEJA_MODO_TESTE: m }, TMP), /EMITEJA_MODO_TESTE=1/, String(m));
  }
});

test("Endereços inválidos: recusados", () => {
  for (const u of ["https://127.0.0.1:5000", "http://localhost:5000", "http://127.0.0.2:5000", "http://0.0.0.0:5000", "http://10.0.0.5:5000",
    "http://sefin.nfse.gov.br", "https://sefin.nfse.gov.br/SefinNacional", "http://user@127.0.0.1:5000", "http://127.0.0.1:5000/SefinNacional",
    "http://127.0.0.1:5000@exemplo.com", "http://127.0.0.1", "http://127.0.0.1:80", "http://127.0.0.1:70000", "http://0x7f.0.0.1:5000",
    "http://[::1]:5000", "127.0.0.1:5000", "http://127.0.0.1:5000?x=1", " http://127.0.0.1:5000"]) {
    assert.throws(() => configSimulado({ ...ok, EMITEJA_SEFIN_SIMULADO: u }, TMP), /recusado/, u);
  }
});

test("Pasta de dados fora da pasta temporária (como a do escritório): recusado", () => {
  assert.throws(() => configSimulado(ok, undefined), /EMITEJA_BASE/);
  for (const b of ["/srv/EmiteJa", "C:\\EmiteJa", path.join(os.homedir(), "EmiteJa"), os.tmpdir() + "-falso/x"]) {
    assert.throws(() => configSimulado(ok, b), /pasta temporária/, b);
  }
});

test("nfse.usarSimulado só aceita endereço local já validado", () => {
  nfse.usarSimulado({ origin: "https://sefin.nfse.gov.br" }); assert.equal(nfse.simuladoAtivo(), false);
  nfse.usarSimulado({ origin: "http://127.0.0.1:5000" }); assert.equal(nfse.simuladoAtivo(), true);
  nfse.usarSimulado(null); assert.equal(nfse.simuladoAtivo(), false);
});

// O programa empacotado, com configuração errada, recusa abrir (sai antes de escutar a porta).
const PROGRAMA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "programa", "emiteja.cjs");
const abrir = (env) => new Promise((ok) => {
  const c = spawn(process.execPath, [PROGRAMA], { env: { ...process.env, EMITEJA_NAO_ABRIR: "1", EMITEJA_PORTA: String(40000 + Math.floor(Math.random() * 20000)), EMITEJA_MODO_TESTE: "", EMITEJA_SEFIN_SIMULADO: "", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let s = ""; c.stdout.on("data", (d) => { s += d; if (/aberto em/.test(s)) c.kill(); }); c.stderr.on("data", (d) => (s += d));
  const t = setTimeout(() => c.kill(), 8000);
  c.on("exit", (code) => { clearTimeout(t); ok({ code, s }); });
});
for (const [nome, env, espera] of [
  ["sem modo de teste", { EMITEJA_SEFIN_SIMULADO: "http://127.0.0.1:5000" }, /EMITEJA_MODO_TESTE=1/],
  ["endereço externo", { EMITEJA_MODO_TESTE: "1", EMITEJA_SEFIN_SIMULADO: "http://sefin.nfse.gov.br" }, /127\.0\.0\.1:<porta>/],
  ["pasta fora da temporária", { EMITEJA_MODO_TESTE: "1", EMITEJA_SEFIN_SIMULADO: "http://127.0.0.1:5000", EMITEJA_BASE: "/srv/emiteja-nao-existe" }, /pasta temporária/],
]) {
  test(`Programa não abre com simulado mal configurado: ${nome}`, async () => {
    const r = await abrir({ EMITEJA_BASE: fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-abrir-")), ...env });
    assert.equal(r.code, 2, r.s); assert.match(r.s, espera); assert.doesNotMatch(r.s, /aberto em/);
  });
}
test("Programa abre normal sem simulado e com o simulado completo (com aviso)", async () => {
  const normal = await abrir({ EMITEJA_BASE: fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-abrir-")) });
  assert.match(normal.s, /aberto em/); assert.doesNotMatch(normal.s, /SIMULADO/);
  const sim = await abrir({ EMITEJA_BASE: fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-abrir-")), EMITEJA_MODO_TESTE: "1", EMITEJA_SEFIN_SIMULADO: "http://127.0.0.1:5000" });
  assert.match(sim.s, /MODO DE TESTE: Emissor Nacional SIMULADO/); assert.match(sim.s, /aberto em/);
});

// 404 em JSON = o Emissor diz que a DPS não existe (número livre); 404 em HTML (proxy/rota) = resultado incerto.
test("consultarDps: 404 do Emissor libera, 404 sem JSON fica incerto", async () => {
  const http = await import("node:http");
  let corpo = "{}";
  const srv = http.createServer((q, r) => { r.writeHead(404); r.end(corpo); }).listen(0, "127.0.0.1");
  await new Promise((ok) => srv.once("listening", ok));
  try {
    nfse.usarSimulado({ origin: `http://127.0.0.1:${srv.address().port}` });
    assert.deepEqual(await nfse.consultarDps(2, "DPS1", {}), { encontrada: false });
    corpo = "<html>Not Found</html>";
    await assert.rejects(nfse.consultarDps(2, "DPS1", {}), (e) => e.indeterminado === true);
  } finally { nfse.usarSimulado(null); srv.close(); }
});
