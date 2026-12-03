// Gera o PDF de um documento HTML (DANFSe/DANFE) com o Microsoft Edge que já vem no Windows, em modo invisível.
// É o mesmo motor (Chromium) usado na conferência do DANFSe com a NT 008/2026.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";

function acharNavegador() {
  const cands = process.platform === "win32"
    ? [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean).flatMap((b) => [
        path.join(b, "Microsoft", "Edge", "Application", "msedge.exe"), path.join(b, "Google", "Chrome", "Application", "chrome.exe")])
    : [process.env.EMITEJA_CHROMIUM, "/opt/pw-browsers/chromium", "/usr/bin/chromium", "/usr/bin/google-chrome"].filter(Boolean);
  for (const c of cands) {
    try {
      const st = fs.statSync(c);
      if (st.isFile()) return c;
      if (st.isDirectory()) { // pasta do Playwright: procura o executável dentro
        const achado = fs.readdirSync(c, { recursive: true }).map(String).find((f) => /(^|\/)chrome$/.test(f));
        if (achado) return path.join(c, achado);
      }
    } catch {}
  }
  return null;
}

export function htmlParaPdf(html) {
  const exe = acharNavegador();
  if (!exe) return Promise.reject(Object.assign(new Error("Não achei o Microsoft Edge neste computador para gerar o PDF. Abra o documento e use Imprimir > Salvar como PDF."), { usuario: true }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-pdf-"));
  const ent = path.join(dir, "doc.html"), sai = path.join(dir, "doc.pdf");
  fs.writeFileSync(ent, html);
  const args = ["--headless", "--disable-gpu", "--no-sandbox", "--no-first-run", "--disable-extensions", `--user-data-dir=${path.join(dir, "perfil")}`,
    "--no-pdf-header-footer", "--print-to-pdf-no-header", `--print-to-pdf=${sai}`, "file:///" + ent.replace(/\\/g, "/").replace(/^\//, "")];
  return new Promise((ok, falha) => {
    execFile(exe, args, { timeout: 60000, windowsHide: true }, (e) => {
      try {
        if (fs.existsSync(sai) && fs.statSync(sai).size > 0) { const b = fs.readFileSync(sai); ok(b); }
        else falha(Object.assign(new Error("Não consegui gerar o PDF" + (e ? ": " + e.message.split("\n")[0] : ".")), { usuario: true }));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  });
}
