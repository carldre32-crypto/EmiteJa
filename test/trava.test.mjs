// Trava entre computadores: de outro PC (ou de versão antiga) só cai depois de 10 min; do mesmo PC, quando o dono já fechou.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { comTravaArquivo } from "../src/store.js";

const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-trava-"));
const travar = (p, dono, minutos) => {
  const f = path.join(p, ".trava"); fs.writeFileSync(f, JSON.stringify(dono));
  const t = new Date(Date.now() - minutos * 60000); fs.utimesSync(f, t, t);
};

test("Trava de outro PC com 1 min continua; com 11 min é descartada", () => {
  const p = pasta();
  travar(p, { host: "OUTRO-PC", pid: 1 }, 1);
  assert.throws(() => comTravaArquivo(p, () => 1, { espera: 200 }), /outro computador/);
  travar(p, { host: "OUTRO-PC", pid: 1 }, 11);
  assert.equal(comTravaArquivo(p, () => 42, { espera: 200 }), 42);
});

test("Trava de versão antiga (sem host/PID) segue a mesma regra", () => {
  const p = pasta();
  travar(p, { quem: "x" }, 1);
  assert.throws(() => comTravaArquivo(p, () => 1, { espera: 200 }), /outro computador/);
  travar(p, { quem: "x" }, 11);
  assert.equal(comTravaArquivo(p, () => 42, { espera: 200 }), 42);
});

test("Trava deste PC de um processo que já fechou é descartada", () => {
  const p = pasta();
  travar(p, { host: os.hostname(), pid: 2 ** 22 + 12345 }, 1);
  assert.equal(comTravaArquivo(p, () => 42, { espera: 200 }), 42);
});
