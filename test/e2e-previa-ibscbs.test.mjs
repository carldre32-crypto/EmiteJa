// Ponta a ponta da etapa 6 (prévia IBS/CBS informativa), com o programa empacotado e o Emissor Nacional falso.
// Confere a caixa na tela de emissão, que a prévia não grava nada, e que a DPS enviada não leva nenhum valor da prévia.
// EMITEJA_PRINTS=<pasta> guarda as capturas de tela da conferência visual.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao, declararReducao } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const PRINTS = process.env.EMITEJA_PRINTS || "";
const EMPRESA = { regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0", regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 3, cTribNac: "171901", cNBS: "113022100", fone: "9132428603",
  logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };  // regime normal, com o direito à redução declarado: é quem tem a conta
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, competencia: "2026-12-01",
  toma: { doc: "11222333000181", nome: "TOMADOR FICTICIO DE TESTE LTDA", cMun: "3106200", cep: "30130000", logradouro: "RUA DE TESTE", numero: "100", bairro: "CENTRO" } };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;
const configTexto = () => fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "config.json"), "utf8");

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: EMPRESA });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  const b = await declararReducao(api, ativa); assert.ok(b.ok, b.erro);
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

test("Servidor: prévia da classificação da empresa, sem gravar nada", pular, async () => {
  const antes = configTexto(), notasAntes = JSON.stringify(Object.values(await api("/api/notas")));
  const p = await api("/api/nfse/previa-ibscbs", { empresa: ativa, tpAmb: 1, dados: DADOS });
  assert.equal(p.informativa, true);
  assert.equal(p.situacao, "incompleta"); assert.ok(p.pendencias.every((x) => x.campo === "base"), JSON.stringify(p.pendencias)); // só a ressalva do ISS fora da base
  assert.equal(p.classificacao.origem, "empresa");
  assert.deepEqual([p.valores.ibsUf, p.valores.ibsMun, p.valores.cbs, p.valores.total], [1.13, 0, 10.21, 11.34]);
  assert.match(p.classificacao.url, /^\/api\/lc214\/pdf\?c=200052/);
  // classificação da nota copiada prevalece, como na DPS; a da empresa não muda
  const q = await api("/api/nfse/previa-ibscbs", { empresa: ativa, tpAmb: 1, dados: { ...DADOS, ibsCbs: { cst: "200", cClassTrib: "200028", cIndOp: "100301" } } });
  assert.equal(q.classificacao.origem, "nota"); assert.equal(q.classificacao.cClassTrib, "200028");
  assert.ok(q.avisos.some((a) => a.campo === "nbs" && a.tipo === "divergente"));
  assert.equal(configTexto(), antes);
  assert.equal(JSON.stringify(Object.values(await api("/api/notas"))), notasAntes);
  assert.equal(gov.recebidos.length, 0);                              // nada transmitido
});

test("Tela de emissão: caixa da prévia com valores, origem da classificação e pendências marcadas", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1000 } });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]');
  await pg.fill("#s-valor", "1.621,00");
  await pg.fill("#s-comp-data", "2026-12-01");
  await abrirSecao(pg, 4);
  const box = pg.locator("#s-rtc");
  await box.locator('[data-rtc="cbs"]').waitFor();
  let t = (await box.innerText()).replace(/\s+/g, " ");
  assert.match(t, /informativa, não vai na DPS/);
  assert.match(t, /da configuração da empresa: CST 200 .* cClassTrib 200052 .* cIndOp 100301/);
  assert.match(t, /IBS estadual 0,10% − 30% = 0,07% R\$ 1,13/);
  assert.match(t, /CBS 0,90% − 30% = 0,63% R\$ 10,21/);
  assert.match(t, /Total IBS\/CBS previsto .* R\$ 11,34/);
  assert.match(t, /Prévia informativa: não vai na DPS/);
  // ambiente de teste: aviso de que a Produção Restrita usa 2027
  await pg.click("#env-h");
  await box.locator('[data-campo="ambiente"]').waitFor();
  if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await box.scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(PRINTS, "etapa6-previa-teste-2026.png"), fullPage: false }); }
  // jan/2027: transição (cobrança só a partir de 01/03/2027, STF): sem conta, com o aviso
  await pg.fill("#s-comp-data", "2027-01-15");
  await box.locator('li[data-campo="competencia"]').waitFor();
  t = (await box.innerText()).replace(/\s+/g, " ");
  assert.match(t, /Competência 01\/2027: período de transição/);
  assert.equal(await box.locator("[data-rtc]").count(), 0);
  // 2028: fora dos 12 meses da declaração, a redução não é calculada; a CBS provisória segue marcada como incerta
  await pg.fill("#s-comp-data", "2028-01-15");
  await box.locator('li[data-campo="aliquotaCbs"]').waitFor();
  t = (await box.innerText()).replace(/\s+/g, " ");
  assert.equal(await box.locator("[data-rtc]").count(), 0); assert.match(t, /competência da nota está fora desse período/);
  assert.match(t, /Incerto ?CBS de 2028 provisória/);
  if (PRINTS) await box.screenshot({ path: path.join(PRINTS, "etapa6-previa-2027.png") });
  // sem valor: nada calculado, falta marcada
  await pg.fill("#s-valor", "");
  await box.locator('li[data-campo="valor"]').waitFor();
  assert.equal(await box.locator("[data-rtc]").count(), 0);
  assert.match((await box.innerText()).replace(/\s+/g, " "), /Falta ?Valor do serviço não informado/);
  assert.deepEqual(erros, []);
});

test("Simples puro: a caixa e o imposto previsto não mostram redução nem IBS/CBS do regime regular", pular, async () => {
  const e = await api("/api/empresa", { empresa: { ...EMPRESA, crt: 1 } }); assert.ok(e.ok, e.erro);
  const pg = await nav.newPage();
  await pg.goto(`${URLBASE}/?t=${TOKEN}`); await pg.click('nav.menu button[data-p="p-nfse"]');
  await pg.fill("#s-valor", "1.621,00"); await pg.fill("#s-comp-data", "2026-12-01"); await abrirSecao(pg, 4);
  await pg.locator('#s-rtc [data-situacao="no-das"]').waitFor();
  assert.equal(await pg.locator("#s-rtc [data-rtc]").count(), 0);
  assert.match(await pg.locator("#s-rtc").innerText(), /apurado no PGDAS.*a redução do cClassTrib não se aplica/);
  assert.doesNotMatch(await pg.locator("#s-prev").innerText(), /Redução de|CBS 0,|IBS 0,/);
  await pg.close();
  await api("/api/empresa", { empresa: EMPRESA });
});

test("Empresa sem classificação: prévia diz o que falta e não inventa CST/cClassTrib", pular, async () => {
  const e = await api("/api/empresa", { empresa: { ...EMPRESA, cstIbsCbs: "", cClassTrib: "", cIndOp: "" } });
  assert.ok(e.ok, e.erro);
  const p = await api("/api/nfse/previa-ibscbs", { empresa: ativa, tpAmb: 1, dados: DADOS });
  assert.equal(p.situacao, "sem-calculo"); assert.equal(p.valores, null);
  assert.deepEqual([p.classificacao.cst, p.classificacao.cClassTrib], ["", ""]);
  assert.ok(p.pendencias.some((x) => x.campo === "classificacao" && x.tipo === "ausente"));
  const cfg = JSON.parse(configTexto());
  assert.equal(cfg.empresa.cClassTrib, "");                           // continua vazio: nada preenchido sozinho
  await api("/api/empresa", { empresa: EMPRESA });                    // volta a classificação para o próximo teste
});

test("Emitir depois da prévia: a DPS leva só CST, cClassTrib e cIndOp, nenhum valor da prévia", pular, async () => {
  await api("/api/nfse/previa-ibscbs", { empresa: ativa, tpAmb: 2, dados: DADOS });
  gov.recebidos = []; gov.modo = "normal";
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: DADOS });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  assert.equal(gov.recebidos.length, 1);
  const grupo = gov.recebidos[0].xml.match(/<IBSCBS>[\s\S]*?<\/IBSCBS>/)[0];
  assert.match(grupo, /<cIndOp>100301<\/cIndOp>/);
  assert.match(grupo, /<CST>200<\/CST><cClassTrib>200052<\/cClassTrib>/);
  assert.doesNotMatch(grupo, /vBC|pIBS|pCBS|vIBS|vCBS|pRed/);
  assert.doesNotMatch(gov.recebidos[0].xml, /previa|informativa/i);
});
