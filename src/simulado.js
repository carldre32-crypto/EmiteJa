// Emissor Nacional simulado, só para testes automatizados (test/e2e-*.test.mjs).
// Para ligar, as TRÊS condições são obrigatórias; se EMITEJA_SEFIN_SIMULADO estiver definido e faltar qualquer uma,
// o programa não abre (nunca cai em silêncio para o Emissor Nacional de verdade, nem o contrário):
//   1. EMITEJA_MODO_TESTE=1;
//   2. EMITEJA_SEFIN_SIMULADO=http://127.0.0.1:<porta> (só esse formato: sem nome de máquina, usuário, caminho ou https);
//   3. a pasta dos dados (EMITEJA_BASE) dentro da pasta temporária do sistema, nunca a pasta do escritório.
// O EmiteJa.bat não define essas variáveis.
import os from "node:os";
import path from "node:path";

const falha = (msg) => { throw new Error("Emissor Nacional simulado recusado: " + msg); };

export function configSimulado(env = process.env, base = env.EMITEJA_BASE) {
  const v = env.EMITEJA_SEFIN_SIMULADO;
  if (v === undefined || v === "") return null;
  if (env.EMITEJA_MODO_TESTE !== "1") falha("falta EMITEJA_MODO_TESTE=1.");
  const m = /^http:\/\/127\.0\.0\.1:(\d{2,5})\/?$/.exec(String(v));
  if (!m || Number(m[1]) < 1024 || Number(m[1]) > 65535) falha("o endereço precisa ser exatamente http://127.0.0.1:<porta> (porta 1024 a 65535).");
  if (!base) falha("falta EMITEJA_BASE apontando para uma pasta temporária.");
  const tmp = path.resolve(os.tmpdir()) + path.sep;
  if (!(path.resolve(base) + path.sep).startsWith(tmp)) falha(`a pasta dos dados (${base}) não está dentro da pasta temporária do sistema.`);
  return { origin: `http://127.0.0.1:${Number(m[1])}` };
}
