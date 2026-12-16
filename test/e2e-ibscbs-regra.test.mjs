// Ponta a ponta das regras de IBS/CBS na emissão (servidor): emissão avulsa, cópia e lote passam pela mesma trava.
// Programa empacotado + Emissor Nacional falso; nada sai para a internet. Cenário: a nota 10 de 16/12/2026 (Simples,
// serviço contábil, Configuração sem classificação IBS/CBS).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const TOMA = { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" };
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", valor: 1621, cTribNac: "171901", cNBS: "113022100", toma: TOMA };
const EMPRESA = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA A", numero: "1", bairro: "MARCO", cep: "66093675",
  cstIbsCbs: "", cClassTrib: "", cIndOp: "" };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;
const notas = () => JSON.parse(fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "notas.json"), "utf8"));
const emitir = (dados, extra = {}) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados, ...extra });
const salvarEmpresa = async (mais) => { const e = await api("/api/empresa", { empresa: { ...EMPRESA, ...mais } }); assert.ok(e.ok, e.erro); ativa = e.ativa; return e; };

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  await salvarEmpresa({});
  gov.recebidos = []; gov.modo = "normal"; gov.emit = null;
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

test("2026, sem classificação: sem confirmação não transmite; com confirmação sai sem o grupo e fica registrado na nota", pular, async () => {
  const antes = gov.recebidos.length, proximo = (await api("/api/estado")).nfse.proximo[2];
  const r = await emitir({ ...DADOS, competencia: "2026-12-02" });
  assert.equal(r.ok, false); assert.equal(r.codigo, "confirmar-sem-ibscbs");
  assert.match(r.erro, /SEM o grupo IBS\/CBS.*01\/01\/2027.*confirme/);
  assert.equal(gov.recebidos.length, antes);                               // nada foi ao governo
  assert.equal((await api("/api/estado")).nfse.proximo[2], proximo);       // número não foi gasto
  const ok = await emitir({ ...DADOS, competencia: "2026-12-02" }, { confirmarSemIbsCbs: true });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.doesNotMatch(gov.recebidos.at(-1).xml, /<IBSCBS>/);
  const reg = notas().find((n) => n.chave === ok.chave);
  assert.equal(reg.semIbsCbs.obrigatorioDesde, "2027-01-01");
  assert.match(reg.semIbsCbs.confirmadoPor, / em /); assert.ok(reg.semIbsCbs.em);
});

test("2027, sem classificação: bloqueado mesmo confirmando (serviço contábil, Simples: 01/01/2027)", pular, async () => {
  const antes = gov.recebidos.length;
  const r = await emitir({ ...DADOS, competencia: "2027-01-05" }, { confirmarSemIbsCbs: true });
  assert.equal(r.ok, false); assert.match(r.erro, /Nenhuma nota foi enviada. A partir de 01\/01\/2027 o grupo IBS\/CBS é obrigatório/);
  assert.equal(gov.recebidos.length, antes);
  // subitem 1.05 (licenciamento de programa) no Simples só a partir de 01/03/2027: ainda pede confirmação
  const sw = await emitir({ ...DADOS, cTribNac: "010501", competencia: "2027-01-05" });
  assert.equal(sw.codigo, "confirmar-sem-ibscbs");
});

test("Grupo com erro bloqueia em qualquer data; grupo certo emite com CST, cClassTrib e cIndOp na DPS", pular, async () => {
  await salvarEmpresa({ cstIbsCbs: "000", cClassTrib: "200052", cIndOp: "100301" });
  const antes = gov.recebidos.length;
  const r = await emitir({ ...DADOS, competencia: "2026-12-02" }, { confirmarSemIbsCbs: true });
  assert.equal(r.ok, false); assert.match(r.erro, /pertence ao CST 200, mas a nota está com CST 000/);
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "", cIndOp: "" });   // pela metade
  assert.match((await emitir({ ...DADOS, competencia: "2026-12-02" }, { confirmarSemIbsCbs: true })).erro, /pela metade/);
  assert.equal(gov.recebidos.length, antes);
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" });
  const ok = await emitir({ ...DADOS, competencia: "2027-01-05" });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.match(gov.recebidos.at(-1).xml, /<IBSCBS><cIndOp>100301<\/cIndOp><valores><trib><CST>200<\/CST><cClassTrib>200052<\/cClassTrib><\/trib><\/valores><\/IBSCBS>/);
  assert.equal(notas().find((n) => n.chave === ok.chave).semIbsCbs, undefined);
});

test("Cópia e lote: a classificação da empresa é conferida para a nova operação e a emissão usa a mesma trava", pular, async () => {
  await salvarEmpresa({});                                                  // sem classificação de novo
  const base = notas().find((n) => n.status === "autorizada");
  const cp = await api("/api/nfse/copiar", { empresa: ativa, grupos: ["descricao", "valor", "codigos", "tomador"], competencia: "2027-01-10", itens: [{ chave: base.chave }] });
  const it = cp.itens[0];
  assert.equal(it.ibsCbs.situacao, "bloquear");
  assert.ok(it.avisos.some((a) => /A partir de 01\/01\/2027 o grupo IBS\/CBS é obrigatório/.test(a)), it.avisos.join(" | "));
  assert.equal(it.dados.ibsCbs, undefined);                                 // nada tributário foi posto na cópia
  const antes = gov.recebidos.length;
  // lote: a tela manda cada nota com origem e, se marcado, confirmarSemIbsCbs; em 2027 nem assim passa
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: it.dados, origem: base.chave, confirmarNovaCopia: true, confirmarSemIbsCbs: true });
  assert.equal(r.ok, false); assert.match(r.erro, /obrigatório/);
  // competência de 2026: só com confirmação
  const cp26 = (await api("/api/nfse/copiar", { empresa: ativa, grupos: ["descricao", "valor", "codigos", "tomador"], competencia: "2026-12-20", itens: [{ chave: base.chave }] })).itens[0];
  assert.equal(cp26.ibsCbs.situacao, "confirmar");
  const sem = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: cp26.dados, origem: base.chave, confirmarNovaCopia: true });
  assert.equal(sem.codigo, "confirmar-sem-ibscbs");
  assert.equal(gov.recebidos.length, antes);
  const com = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: cp26.dados, origem: base.chave, confirmarNovaCopia: true, confirmarSemIbsCbs: true });
  assert.equal(com.status, "autorizada", com.erro || com.motivo);
  assert.ok(notas().find((n) => n.chave === com.chave).semIbsCbs);
});

test("Tela: avisos de Configuração por item e confirmação explícita antes de emitir sem IBS/CBS", pular, async () => {
  await salvarEmpresa({});
  const est = await api("/api/estado");
  assert.deepEqual(est.avisosConfig.map((x) => x.campo), ["fone", "email", "cTribMun", "ibsCbs"]);
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 1000 } });
  const pg = await ctx.newPage(); const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]'); await pg.locator("#s-valor").waitFor();
  await abrirSecao(pg, 2);
  const hint = (await pg.locator("#s-cad-hint").innerText()).replace(/\s+/g, " ");
  assert.match(hint, /Configuração: Sem telefone/); assert.match(hint, /Sem CST e cClassTrib do IBS\/CBS: até 01\/01\/2027/);
  await pg.fill("#s-comp-data", "2026-12-02"); await pg.fill("#s-valor", "1.621,00"); await pg.fill("#s-desc", "SERVICOS DE ASSESSORIA CONTABIL");
  await pg.fill("#s-doc", TOMA.doc); await pg.fill("#s-nome", TOMA.nome);
  const antes = gov.recebidos.length;
  await pg.click("#s-go");
  await pg.locator("#s-confirm button", { hasText: "Emitir em teste" }).click();
  const b = pg.locator("#s-result [data-sem-ibscbs]");
  await b.waitFor();
  assert.equal(await b.isDisabled(), true);                               // só depois de marcar a ciência
  assert.equal(gov.recebidos.length, antes);
  await pg.locator("#s-result input[type=checkbox]").check();
  await b.click();
  await pg.locator("#s-result").filter({ hasText: /autorizada|gerada/i }).waitFor({ timeout: 20000 });
  assert.equal(gov.recebidos.length, antes + 1);
  assert.deepEqual(erros, []);
  await ctx.close();
});
