// Senha do certificado lembrada só se a pessoa pedir. Fica cifrada pelo próprio Windows (DPAPI),
// presa ao usuário do Windows que salvou: copiar a pasta para outro login não serve de nada.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import os from "node:os";

// EMITEJA_DPAPI_FALSO (senha só em base64, sem cifrar) é para os testes automáticos fora do Windows. Só vale com
// EMITEJA_MODO_TESTE=1 e nunca no Windows: lá a senha é sempre cifrada pelo DPAPI de verdade.
export function dpapiFalso(env = process.env, plataforma = process.platform) {
  return !!env.EMITEJA_DPAPI_FALSO && env.EMITEJA_MODO_TESTE === "1" && plataforma !== "win32";
}
const FALSO = dpapiFalso();
export const disponivel = process.platform === "win32" || FALSO;

// Um arquivo por usuário do Windows, porque a pasta pode estar num servidor usado por várias pessoas.
export function nomeArquivo() {
  const quem = `${os.userInfo().username}@${os.hostname()}`.toLowerCase();
  return "senha-" + crypto.createHash("sha256").update(quem).digest("hex").slice(0, 16) + ".dpapi";
}

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$itens = @($env:EMITEJA_DPAPI_IN -split ',')
$saida = foreach ($x in $itens) {
  try {
    $b = [Convert]::FromBase64String($x)
    if ($env:EMITEJA_DPAPI_OP -eq 'cifrar') { $r = [Security.Cryptography.ProtectedData]::Protect($b, $null, 'CurrentUser') }
    else { $r = [Security.Cryptography.ProtectedData]::Unprotect($b, $null, 'CurrentUser') }
    [Convert]::ToBase64String($r)
  } catch { '-' }
}
[Console]::Out.Write(($saida -join ','))
`;

// Cifra ou decifra várias de uma vez (abrir o PowerShell leva cerca de um segundo).
function dpapi(op, lista) {
  if (!lista.length) return Promise.resolve([]);
  if (FALSO) { // só para testes fora do Windows
    return Promise.resolve(lista.map((b) => Buffer.from(b, "base64").toString("base64")));
  }
  const cmd = Buffer.from(SCRIPT, "utf16le").toString("base64");
  return new Promise((ok, erro) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", cmd],
      { windowsHide: true, timeout: 20000, env: { ...process.env, EMITEJA_DPAPI_OP: op, EMITEJA_DPAPI_IN: lista.join(",") } },
      (e, out) => {
        if (e) return erro(new Error("O Windows não conseguiu proteger a senha."));
        const r = String(out).trim().split(",");
        if (r.length !== lista.length) return erro(new Error("Resposta inesperada do Windows."));
        ok(r.map((x) => (x === "-" ? null : x)));
      });
  });
}

export async function cifrar(senha) {
  const [r] = await dpapi("cifrar", [Buffer.from(senha, "utf8").toString("base64")]);
  if (!r) throw new Error("O Windows não conseguiu proteger a senha.");
  return r;
}

// Recebe os textos salvos e devolve as senhas (null quando não deu para abrir).
export async function decifrar(salvos) {
  const r = await dpapi("decifrar", salvos.map((s) => String(s).trim()));
  return r.map((x) => (x ? Buffer.from(x, "base64").toString("utf8") : null));
}
