// NF-e do Simples e do MEI na virada de 28/02 para 01/03/2027 (Ato Conjunto RFB/CGIBS 7/2026), no programa empacotado com o relógio
// adiantado só dentro do processo de teste. Nenhuma NF-e é transmitida: só prévia e emissões que têm de ser recusadas antes do envio.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

const COMUM = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", logradouro: "AVENIDA TESTE", numero: "1", bairro: "MARCO", cMun: "1501402", cep: "66093675", ie: "151234567", natOp: "Venda de mercadoria", cfop: "5102",
  csosn: "102", cstPis: "07", cstCofins: "07", pTotTribSN: "0", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0", regIbsCbs: "", regIbsCbsDesde: "", sublimiteDesde: "" };
const REGIMES = { puro: { crt: 1, regIbsCbs: "1" }, mei: { crt: 4 }, hibrido: { crt: 1, regIbsCbs: "2", regIbsCbsDesde: "2027-01" }, regular: { crt: 1, regIbsCbs: "3", regIbsCbsDesde: "2027-01" }, sublimite: { crt: 2, regIbsCbs: "1", sublimiteDesde: "2026-07" } };
const LIVRES = ["puro", "mei"];
const NFE = { dest: { doc: "11222333000181", nome: "CLIENTE", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belem", uf: "PA", cMun: "1501402", cep: "66000000" },
  itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", origem: "0", qtd: 3, vu: 10.5 }], pagamento: "17", frete: 9, presenca: 1, consumidorFinal: 1 };
let srv, TMP, nav; const abertos = [];
before(async () => { srv = await emissorFalso(); TMP = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-relogio-")); if (chromium) nav = await chromium.launch(); });
after(async () => { await nav?.close(); for (const a of abertos) { a.prog.kill(); fs.rmSync(a.BASE, { recursive: true, force: true }); } srv?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

async function abrirEm(instante) {
  const f = path.join(TMP, `${Date.parse(instante)}.cjs`);
  fs.writeFileSync(f, `const D = Date, dif = ${Date.parse(instante)} - D.now(); globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + dif); } static now() { return D.now() + dif; } };`);
  const a = await abrirPrograma(srv, { env: { NODE_OPTIONS: `--require ${f}` } }); abertos.push(a);
  const c = await a.api("/api/certificado", { pfxBase64: pfxDeTeste("teste", 400), senha: "teste" }); assert.ok(c.ok, c.erro);
  a.regime = async (r) => { const e = await a.api("/api/empresa", { empresa: { ...COMUM, ...REGIMES[r] } }); assert.ok(e.ok, e.erro); a.empresa = e.ativa; };
  a.nfe = (acao, tpAmb, mais = {}) => a.api(`/api/nfe/${acao}`, { empresa: a.empresa, tpAmb, dados: NFE, confirmarProducao: true, ...mais });
  return a;
}
const recusada = async (a, r) => {
  const p = await a.nfe("visualizar", 1); assert.equal(p.situacao, "bloquear", `${r} ${p.erro}`);
  const e = await a.nfe("emitir", 1, { previa: p.chave }); assert.equal(e.ok, false); assert.match(e.erro, /^Nenhuma nota foi enviada\. .*grupo IBS\/CBS/, r); return p.mensagens[0];
};

test("28/02/2027 23:50: Simples puro e MEI saem em produção com aviso; híbrido, regular e sublimite bloqueados", async () => {
  const a = await abrirEm("2027-02-28T23:50:00-03:00");
  for (const r of Object.keys(REGIMES)) {
    await a.regime(r); const t = await a.nfe("visualizar", 2); assert.equal(t.situacao, "ok", `${r} ${t.erro}`);     // homologação livre
    if (LIVRES.includes(r)) {
      const p = await a.nfe("visualizar", 1); assert.equal(p.situacao, "ok", `${r} ${p.erro}`); assert.match(p.html, /28\/02\/2027/);
      for (const v of [p, t]) assert.match(v.avisos.join(" "), /A partir de 01\/03\/2027.*em produção em 01\/03\/2027/, r);
      const e = await a.api("/api/estado"); assert.match(e.avisoNfeFuturo, /01\/03\/2027/); assert.deepEqual(e.avisosNfe, [], r);
    } else { assert.match(await recusada(a, r), /desde 01\/01\/2027, por segurança/); assert.match(t.avisos.join(" "), /Em produção esta nota não sai/); }
  }
});

test("01/03/2027 00:00: todos bloqueados em produção, homologação aberta com aviso, nada gravado nem numerado", async () => {
  const a = await abrirEm("2027-03-01T00:00:00-03:00"), antes = gov.recebidos.length;
  for (const r of Object.keys(REGIMES)) {
    await a.regime(r); const t = await a.nfe("visualizar", 2); assert.equal(t.situacao, "ok", `${r} ${t.erro}`); assert.match(t.avisos.join(" "), /Em produção esta nota não sai/, r);
    const msg = await recusada(a, r); assert.match(msg, LIVRES.includes(r) ? /desde 01\/03\/2027/ : /por segurança/, r); assert.doesNotMatch(msg, /03\/08\/2026/);
    const e = await a.api("/api/estado"); assert.equal(e.avisoNfeFuturo, ""); assert.equal(e.nfe.proximo[1], 1); assert.equal(e.empresa.crt, REGIMES[r].crt);
  }
  assert.equal(Object.values(await a.api("/api/notas")).filter((n) => n?.tipo === "nfe").length, 0); assert.equal(gov.recebidos.length, antes);
});

test("Dezembro de 2026 na tela: o aviso do Simples puro aparece na NF-e e não diz que impede", { skip: !chromium && "Playwright não instalado" }, async () => {
  const a = await abrirEm("2026-12-22T12:00:00-03:00"); await a.regime("puro");
  const pg = await nav.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 }), erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${a.URLBASE}/?t=${a.TOKEN}`); await pg.click('nav.menu button[data-p="p-nfe"]'); await pg.locator("#n-cad-hint", { hasText: "Aviso: A partir de 01/03/2027" }).waitFor();
  assert.doesNotMatch(await pg.locator("#n-cad-hint").innerText(), /Impede/); assert.deepEqual(erros, []);
  if (process.env.EMITEJA_PRINTS) await pg.screenshot({ path: path.join(process.env.EMITEJA_PRINTS, "nfe-aviso.png") });
  await pg.close();
});
