// Confere se programa/emiteja.cjs (o que o EmiteJa.bat roda) corresponde ao código-fonte atual:
// refaz o empacotamento numa pasta temporária, com as mesmas opções do "npm run build", e compara byte a byte.
// Uso: node scripts/conferir-programa.mjs   (sai com erro se for diferente)
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, "package.json"), "utf8"));
// Opções lidas do próprio script "build", para não divergir dele.
const cmd = pkg.scripts.build;
const loader = Object.fromEntries([...cmd.matchAll(/--loader:(\.\w+)=(\w+)/g)].map((m) => [m[1], m[2]]));
const target = (cmd.match(/--target=(\S+)/) || [])[1];
const saida = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-conferir-")), "emiteja.cjs");
await build({ entryPoints: [path.join(RAIZ, "src", "server.js")], bundle: true, platform: "node", format: "cjs", target, loader, outfile: saida, logLevel: "error" });
const h = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const atual = h(path.join(RAIZ, "programa", "emiteja.cjs")), novo = h(saida);
fs.rmSync(path.dirname(saida), { recursive: true, force: true });
console.log(`programa/emiteja.cjs  sha256 ${atual}\nrefeito do código-fonte sha256 ${novo}`);
if (atual !== novo) { console.error("DIFERENTE: rode npm run build e commite programa/emiteja.cjs."); process.exit(1); }
console.log("Igual: o programa empacotado corresponde ao código-fonte.");
