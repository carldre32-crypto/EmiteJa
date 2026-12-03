// Gera o DANFSe em PDF a partir de um XML de NFS-e (uso de desenvolvimento: precisa do Chromium/Playwright).
// Uso: node scripts/danfse-pdf.mjs nota.xml saida.pdf [--cancelada]
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const [xmlPath, pdfPath] = process.argv.slice(2);
if (!xmlPath || !pdfPath) { console.error("Uso: node scripts/danfse-pdf.mjs nota.xml saida.pdf [--cancelada]"); process.exit(1); }
const out = join(mkdtempSync(join(tmpdir(), "danfse-")), "danfse.cjs");
await build({ entryPoints: [new URL("../src/danfse.js", import.meta.url).pathname], bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".png": "dataurl", ".csv": "text" }, logLevel: "error" });
const require = createRequire(import.meta.url);
const { danfseHtml } = require(out);
const html = danfseHtml(readFileSync(xmlPath, "utf8"), { cancelada: process.argv.includes("--cancelada") });
const { chromium } = require("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
await page.emulateMedia({ media: "print" });
writeFileSync(pdfPath, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
await browser.close();
console.log("PDF gerado:", pdfPath);
