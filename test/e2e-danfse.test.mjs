// Ponta a ponta da etapa 5 (DANFSe próprio), com o programa empacotado e o Emissor Nacional falso (nada sai para a internet).
// Emite uma NFS-e de teste, abre o DANFSe pelo histórico, baixa o PDF e confere o PDF campo a campo com o XML guardado.
// EMITEJA_PRINTS=<pasta> guarda as capturas de tela da conferência visual.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, AQUI, emitirConfirmandoIbsCbs } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const PRINTS = process.env.EMITEJA_PRINTS || "";
const DESC = "SERVICOS DE ASSESSORIA CONTABIL EXECUTADOS NA COMPETENCIA 11/2026 CONFORME CONTRATO. NAO PASSIVEL DAS RETENCOES FEDERAIS DE IR, PIS, COFINS E CSLL DEVIDO A EMPRESA SER OPTANTE PELO SIMPLES NACIONAL.";
const DADOS = { descricao: DESC, retencao: 1, valor: 1621, competencia: "2026-12-08",
  toma: { doc: "11222333000181", nome: "TOMADOR FICTICIO DE TESTE LTDA", cMun: "3106200", cep: "30130000", logradouro: "RUA DE TESTE", numero: "100", bairro: "CENTRO" } };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav, nota;

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR",
    logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675" } });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  // Cadastro Nacional (emit) com outro telefone, para provar que o DANFSe usa o da DPS
  gov.recebidos = []; gov.modo = "normal"; gov.completa = true;
  gov.emit = { razao: "EMPRESA DE TESTE", logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675", fone: "9132412526", email: "outro@exemplo.com" };
  const r = await emitirConfirmandoIbsCbs(api, { empresa: ativa, tpAmb: 2, dados: DADOS });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  nota = Object.values(await api("/api/notas")).find((n) => n.tipo === "nfse" && n.status === "autorizada");
  assert.ok(nota?.chave);
  nav = await chromium.launch();
});
after(async () => { gov.completa = false; if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

const baixar = async (p) => { const r = await fetch(`${URLBASE}${p}${nota.chave}?t=${TOKEN}&e=${encodeURIComponent(ativa)}`); assert.equal(r.status, 200, p); return r; };

test("Histórico > DANFSe abre o documento montado do XML autorizado", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 900 } });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-hist"]');
  const botao = pg.locator("#h-body a", { hasText: /^DANFSe$/ }).first();
  await botao.waitFor();
  const [aba] = await Promise.all([pg.context().waitForEvent("page"), botao.click()]);
  await aba.waitForLoadState("load");
  const t = (await aba.locator("body").innerText()).replace(/\s+/g, " ");
  assert.match(t, /DANFSe v2\.0/);
  assert.match(t, /NFS-e SEM VALIDADE JURÍDICA/);                // ambiente de teste
  assert.match(t, /Município: Belém - PA/);
  assert.match(t, /Telefone \(91\) 3242-8603/);                  // o da DPS (cadastro da empresa)
  assert.match(t, /BELEM@BLOISEOLIVEIRA\.COM\.BR/);
  assert.doesNotMatch(t, /3241-2526|outro@exemplo/);             // nunca o do emit
  assert.match(t, /TOMADOR FICTICIO DE TESTE LTDA/);
  assert.match(t, /COMPETÊNCIA DA NFS-e 08\/12\/2026/);
  assert.ok(t.includes(DESC), "descrição inteira");
  assert.match(t, /VALOR DA OPERAÇÃO \/ SERVIÇO R\$ 1\.621,00/);
  assert.match(t, /VALOR LÍQUIDO DA NFS-e R\$ 1\.621,00/);
  assert.doesNotMatch(t, /undefined|NaN/);
  if (PRINTS) {
    fs.mkdirSync(PRINTS, { recursive: true });
    await pg.screenshot({ path: path.join(PRINTS, "etapa5-historico.png") });
    await aba.setViewportSize({ width: 900, height: 1300 });
    await aba.screenshot({ path: path.join(PRINTS, "etapa5-danfse-tela.png"), fullPage: true });
  }
  assert.deepEqual(erros, []);
});

test("Baixar PDF: 1 página A4, campos conferem com o XML guardado, e o XML não muda", pular, async () => {
  const xmlAntes = await (await baixar("/xml/")).text();
  const r = await baixar("/pdf/");
  assert.equal(r.headers.get("content-type"), "application/pdf");
  const pdf = Buffer.from(await r.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const dir = fs.mkdtempSync(path.join(BASE, "conf-"));
  fs.writeFileSync(path.join(dir, "nota.xml"), xmlAntes); fs.writeFileSync(path.join(dir, "nota.pdf"), pdf);
  let saida;
  try { saida = execFileSync(process.execPath, [path.join(AQUI, "..", "scripts", "conferir-danfse.mjs"), path.join(dir, "nota.xml"), path.join(dir, "nota.pdf")], { encoding: "utf8" }); }
  catch (e) { assert.fail("conferência falhou:\n" + String(e.stdout).split("\n").filter((l) => /DIFERENTE|conferem|ATENÇÃO/.test(l)).join("\n")); }
  assert.match(saida, /\*\*(\d+) de \1 campos conferem\.\*\*/);
  if (PRINTS) fs.copyFileSync(path.join(dir, "nota.pdf"), path.join(PRINTS, "etapa5-danfse-programa.pdf"));
  // o XML autorizado guardado continua igual depois de gerar DANFSe e PDF
  assert.equal(await (await baixar("/xml/")).text(), xmlAntes);
  assert.match(xmlAntes, /<Signature/);
});
