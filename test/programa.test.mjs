// Etapa 8: o programa entregue (programa/emiteja.cjs) corresponde ao código-fonte, e os arquivos de abrir/atualizar
// do Windows não ligam o modo de teste nem o Emissor Nacional simulado.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("programa/emiteja.cjs é exatamente o empacotamento do código-fonte atual", () => {
  const saida = execFileSync(process.execPath, [path.join(RAIZ, "scripts", "conferir-programa.mjs")], { encoding: "utf8" });
  assert.match(saida, /Igual: o programa empacotado corresponde ao código-fonte/);
});

test("EmiteJa.bat e atualizar.bat não ligam modo de teste nem simulado; a pasta de dados é a do programa", () => {
  for (const f of ["EmiteJa.bat", "atualizar.bat"]) {
    const t = fs.readFileSync(path.join(RAIZ, f), "utf8");
    assert.doesNotMatch(t, /EMITEJA_MODO_TESTE|EMITEJA_SEFIN_SIMULADO|EMITEJA_DPAPI_FALSO/, f);
    // a pasta de dados é sempre a própria pasta do programa (a do escritório), nunca uma pasta temporária
    for (const m of t.matchAll(/set "EMITEJA_BASE=([^"]*)"/g)) assert.match(m[1], /^%~dp0$|^%EMITEJA_BASE:~0,-1%$/, f);
  }
});

test("O programa empacotado traz as proteções do simulado (três condições) e nenhum endereço simulado fixo", () => {
  const p = fs.readFileSync(path.join(RAIZ, "programa", "emiteja.cjs"), "utf8");
  assert.match(p, /Emissor Nacional simulado recusado/);
  assert.match(p, /EMITEJA_MODO_TESTE !== "1"/);
  assert.doesNotMatch(p, /EMITEJA_SEFIN_SIMULADO\s*=\s*["']http/);
});
