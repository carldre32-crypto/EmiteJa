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
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, cTribNac: "171901", cNBS: "113022100", toma: TOMA };
const EMPRESA = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA A", numero: "1", bairro: "MARCO", cep: "66093675",
  cstIbsCbs: "", cClassTrib: "", cIndOp: "" };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;
const notas = () => JSON.parse(fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "notas.json"), "utf8"));
const emitir = (dados, extra = {}) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados, ...extra });
const salvarEmpresa = async (mais) => { const e = await api("/api/empresa", { empresa: { ...EMPRESA, ...mais } }); assert.ok(e.ok, e.erro); ativa = e.ativa; return e; };

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv, { env: { EMITEJA_HOJE: "2027-12-31" } }));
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
  assert.match(r.confirmacao, /^[0-9a-f]{32}$/); assert.deepEqual(r.pendencias, ["sem-ibscbs"]);
  // "true" não serve mais: a confirmação tem de ser a chave desta nota
  const comTrue = await emitir({ ...DADOS, competencia: "2026-12-02" }, { confirmarSemIbsCbs: true });
  assert.equal(comTrue.codigo, "confirmar-sem-ibscbs"); assert.match(comTrue.erro, /não vale para estes dados/);
  // a chave de uma nota não vale para outra (outro valor)
  const outra = await emitir({ ...DADOS, retencao: 1, valor: 1700, competencia: "2026-12-02" }, { confirmarSemIbsCbs: r.confirmacao });
  assert.equal(outra.codigo, "confirmar-sem-ibscbs");
  assert.equal(gov.recebidos.length, antes);
  const ok = await emitir({ ...DADOS, competencia: "2026-12-02" }, { confirmarSemIbsCbs: r.confirmacao });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.doesNotMatch(gov.recebidos.at(-1).xml, /<IBSCBS>/);
  const reg = notas().find((n) => n.chave === ok.chave);
  assert.equal(reg.semIbsCbs.obrigatorioDesde, "2027-01-01"); assert.deepEqual(reg.semIbsCbs.pendencias, ["sem-ibscbs"]);
  assert.match(reg.semIbsCbs.confirmadoPor, / em /); assert.ok(reg.semIbsCbs.em);
});

test("2027, sem classificação: bloqueado mesmo confirmando (serviço contábil, Simples: 01/01/2027)", pular, async () => {
  const antes = gov.recebidos.length;
  const r = await emitir({ ...DADOS, competencia: "2027-01-05" }, { confirmarSemIbsCbs: "0".repeat(32) });
  assert.equal(r.ok, false); assert.match(r.erro, /Nenhuma nota foi enviada. A partir de 01\/01\/2027 o grupo IBS\/CBS é obrigatório/);
  assert.equal(gov.recebidos.length, antes);
  // subitem 1.05 (licenciamento de programa) no Simples só a partir de 01/03/2027: ainda pede confirmação
  const sw = await emitir({ ...DADOS, cTribNac: "010501", cNBS: "111032100", competencia: "2027-01-05" });
  assert.equal(sw.codigo, "confirmar-sem-ibscbs");
});

test("Grupo com erro bloqueia em qualquer data; grupo certo emite com CST, cClassTrib e cIndOp na DPS", pular, async () => {
  await salvarEmpresa({ cstIbsCbs: "000", cClassTrib: "200052", cIndOp: "100301" });
  const antes = gov.recebidos.length;
  const r = await emitir({ ...DADOS, competencia: "2026-12-02" });
  assert.equal(r.ok, false); assert.match(r.erro, /pertence ao CST 200, mas a nota está com CST 000/);
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "", cIndOp: "" });   // pela metade
  assert.match((await emitir({ ...DADOS, competencia: "2026-12-02" })).erro, /pela metade/);
  // código de serviço inválido sem grupo: indeterminado, não emite
  await salvarEmpresa({});
  assert.match((await emitir({ ...DADOS, cTribNac: "451901", competencia: "2026-12-02" })).erro, /Não dá para saber se o IBS\/CBS é obrigatório/);
  // grupo tributado (200052) sem cIndOp: bloqueia, nem com confirmação (Anexo I 1.02, E0860)
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "" });
  const semInd = await emitir({ ...DADOS, competencia: "2026-12-02" });
  assert.equal(semInd.ok, false); assert.notEqual(semInd.codigo, "confirmar-sem-ibscbs"); assert.match(semInd.erro, /cIndOp\) é obrigatório \(regra E0860/);
  assert.equal(gov.recebidos.length, antes);
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" });
  const ok = await emitir({ ...DADOS, competencia: "2027-01-05" });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.match(gov.recebidos.at(-1).xml, /<IBSCBS><cIndOp>100301<\/cIndOp><valores><trib><CST>200<\/CST><cClassTrib>200052<\/cClassTrib><\/trib><\/valores><\/IBSCBS>/);
  assert.equal(notas().find((n) => n.chave === ok.chave).semIbsCbs, undefined);
});

test("Servidor: gTribRegular, Anexo VIII e Anexo B bloqueiam sem confirmação que libere; cIndOp divergente fica registrado", pular, async () => {
  const antes = gov.recebidos.length;
  // 550016 exige gTribRegular (E0965): nenhuma confirmação, nem forjada nem a do endpoint, libera
  await salvarEmpresa({ cstIbsCbs: "550", cClassTrib: "550016", cIndOp: "100301" });
  for (const extra of [{}, { confirmarSemIbsCbs: "qualquer" }, { confirmarSemIbsCbs: true }]) {
    const r = await emitir({ ...DADOS, competencia: "2026-12-02" }, extra);
    assert.equal(r.ok, false); assert.notEqual(r.codigo, "confirmar-sem-ibscbs"); assert.match(r.erro, /gTribRegular, regras E0965\/E1584/);
  }
  const av = await api("/api/nfse/regra-ibscbs", { empresa: ativa, tpAmb: 2, itens: [{ ...DADOS, competencia: "2026-12-02" }] });
  assert.equal(av.itens[0].situacao, "bloquear"); assert.equal(av.itens[0].confirmacao, undefined);
  // NBS da contabilidade com 000001: fora do Anexo VIII v1.02
  await salvarEmpresa({ cstIbsCbs: "000", cClassTrib: "000001", cIndOp: "100301" });
  assert.match((await emitir({ ...DADOS, competencia: "2026-12-02" })).erro, /Anexo VIII v1\.02\), o NBS 113022100 só admite cClassTrib 200052/);
  // NBS que não existe no Anexo B (E0316), mesmo sem grupo
  await salvarEmpresa({});
  assert.match((await emitir({ ...DADOS, cNBS: "109044000", competencia: "2026-12-02" }, { confirmarSemIbsCbs: "qualquer" })).erro, /NBS 109044000 não existe na lista NBS do Anexo B/);
  assert.equal(gov.recebidos.length, antes);                               // nada foi ao governo
  // cIndOp 030103: o governo recusou (E0901) por não estar no Anexo VII: bloqueia antes de enviar
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "030103" });
  assert.match((await emitir({ ...DADOS, competencia: "2026-12-03" })).erro, /Anexo VII v1\.03.*E0901/);
  assert.equal(gov.recebidos.length, antes);
  // 020202 na contabilidade: não sai em nenhum ambiente, nem mandando uma confirmação; o cadastro e as notas não mudam
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "020202" });
  const notasAntes = JSON.stringify(notas()), d3 = { ...DADOS, competencia: "2026-12-03" };
  const vis = (await api("/api/nfse/regra-ibscbs", { empresa: ativa, tpAmb: 2, itens: [d3] })).itens[0]; assert.equal(vis.situacao, "bloquear"); assert.equal(vis.confirmacao, undefined);
  for (const extra of [{}, { confirmarSemIbsCbs: "qualquer" }, { confirmarSemIbsCbs: true }]) for (const tpAmb of [1, 2]) {
    const c = await api("/api/nfse/emitir", { empresa: ativa, tpAmb, dados: d3, confirmarServico: true, confirmarProducao: true, ...extra });
    assert.equal(c.ok, false); assert.match(c.erro, /020202.*Use 100301/); assert.equal(c.confirmacao, undefined);
  }
  assert.equal(gov.recebidos.length, antes); assert.equal(JSON.stringify(notas()), notasAntes); assert.equal((await api("/api/estado")).empresa.cIndOp, "020202");
  // 100302: vale nas duas tabelas, diverge do INDOP do Anexo VIII: sai, com o aviso gravado na nota
  await salvarEmpresa({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100302" });
  const ok = await emitir({ ...DADOS, competencia: "2026-12-04" });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  const reg = notas().find((n) => n.chave === ok.chave);
  assert.match(reg.avisosIbsCbs.join(" "), /Anexo VIII v1\.02 relaciona ao NBS 113022100 o cIndOp 100301/);
  // a nota grava de onde veio cada valor fiscal enviado
  assert.deepEqual(reg.origemFiscal.cIndOp, { valor: "100302", origem: "configuracao" });
  assert.equal(reg.origemFiscal.cNBS.valor, "113022100");
});

test("Cópia e lote: a classificação da empresa é conferida para a nova operação e a emissão usa a mesma trava", pular, async () => {
  await salvarEmpresa({});                                                  // sem classificação de novo
  const base = notas().find((n) => n.status === "autorizada");
  const cp = await api("/api/nfse/copiar", { empresa: ativa, grupos: ["descricao", "valor", "codigos", "iss", "tomador"], competencia: "2027-01-10", itens: [{ chave: base.chave }] });
  const it = cp.itens[0];
  assert.equal(it.ibsCbs.situacao, "bloquear");
  assert.ok(it.avisos.some((a) => /A partir de 01\/01\/2027 o grupo IBS\/CBS é obrigatório/.test(a)), it.avisos.join(" | "));
  assert.equal(it.dados.ibsCbs, undefined);                                 // nada tributário foi posto na cópia
  const antes = gov.recebidos.length;
  // lote: a tela manda cada nota com origem; em 2027 sem classificação não passa
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: it.dados, origem: base.chave, confirmarNovaCopia: true });
  assert.equal(r.ok, false); assert.match(r.erro, /obrigatório/);
  // competência de 2026: só com confirmação
  const cp26 = (await api("/api/nfse/copiar", { empresa: ativa, grupos: ["descricao", "valor", "codigos", "iss", "tomador"], competencia: "2026-12-20", itens: [{ chave: base.chave }] })).itens[0];
  assert.equal(cp26.ibsCbs.situacao, "confirmar");
  const sem = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: cp26.dados, origem: base.chave, confirmarNovaCopia: true });
  assert.equal(sem.codigo, "confirmar-sem-ibscbs");
  assert.equal(gov.recebidos.length, antes);
  const com = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: cp26.dados, origem: base.chave, confirmarNovaCopia: true, confirmarSemIbsCbs: sem.confirmacao });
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
  await pg.check("#s-confirm [data-servico]");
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

test("Lote pela tela: lista nota por nota o que não sai e o que precisa de confirmação; só a marcada sai; nota alterada depois perde a confirmação", pular, async () => {
  await salvarEmpresa({});
  // avaliação do servidor, nota por nota, com chave própria de cada uma
  const itens = [{ ...DADOS, competencia: "2026-12-10" }, { ...DADOS, retencao: 1, valor: 999, competencia: "2026-12-10" }, { ...DADOS, competencia: "2027-01-10" }, { ...DADOS, cTribNac: "451901", competencia: "2026-12-10" }];
  const av = (await api("/api/nfse/regra-ibscbs", { empresa: ativa, tpAmb: 2, itens })).itens;
  assert.deepEqual(av.map((x) => x.situacao), ["confirmar", "confirmar", "bloquear", "bloquear"]);
  assert.notEqual(av[0].confirmacao, av[1].confirmacao);
  // a chave da 1ª não serve para a 2ª
  assert.equal((await emitir(itens[1], { confirmarSemIbsCbs: av[0].confirmacao })).codigo, "confirmar-sem-ibscbs");
  // a 1ª alterada depois da avaliação (competência mudou) perde a confirmação
  assert.equal((await emitir({ ...itens[0], competencia: "2026-12-11" }, { confirmarSemIbsCbs: av[0].confirmacao })).codigo, "confirmar-sem-ibscbs");
  // a Configuração mudou depois da avaliação: também perde
  await salvarEmpresa({ cIndOp: "100301" });
  assert.match((await emitir(itens[0], { confirmarSemIbsCbs: av[0].confirmacao })).erro, /pela metade/);
  await salvarEmpresa({});

  // tela do lote
  const ctx = await nav.newContext({ viewport: { width: 1280, height: 1000 } });
  const pg = await ctx.newPage(); const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-lote"]');
  await pg.locator('#l-grupos input[data-grupo="descricao"]').waitFor();
  for (const g of ["descricao", "valor", "codigos", "iss", "tomador"]) { const c = pg.locator(`#l-grupos input[data-grupo="${g}"]`); if (!(await c.isChecked())) await c.check(); }
  await pg.fill("#l-mes", new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7));
  await pg.fill("#l-comp", "2026-12-15"); await pg.locator("#l-comp").dispatchEvent("change");
  await pg.click("#l-buscar");
  await pg.locator("[data-copiado]").first().waitFor();
  // marca todas, inclusive as já copiadas (confirmando nova cópia, como a tela pede)
  for (const c of await pg.locator(".lote-item .lote-topo input[type=checkbox]:not([disabled])").all()) if (!(await c.isChecked())) await c.check();
  const marcadas = await pg.locator(".lote-item .lote-topo input[type=checkbox]:checked").count();
  assert.ok(marcadas >= 2, "precisa de ao menos 2 NFS-e no lote: " + marcadas);
  await pg.locator("#l-rodape button", { hasText: /Revisar e emitir/ }).click();
  const conf = pg.locator("[data-lote-confirmar]");
  await conf.waitFor();
  const caixas = conf.locator("input[data-lote-sem-ibscbs]");
  assert.equal(await caixas.count(), marcadas);                  // uma confirmação para cada nota, nenhuma marcada
  assert.equal(await conf.locator("input:checked").count(), 0);
  await caixas.first().check();                                  // só a primeira
  assert.equal(await pg.locator("[data-lote-servico]:checked").count(), 0);
  await pg.click("[data-lote-servico-todas]");
  const antes = gov.recebidos.length;
  await pg.locator("#l-rodape button", { hasText: /Emitir \d+ nota\(s\) em teste/ }).click();
  await pg.locator("#l-rodape .result").filter({ hasText: /emitida/ }).waitFor({ timeout: 30000 });
  const txt = (await pg.locator("#l-rodape .result").first().innerText()).replace(/\s+/g, " ");
  assert.match(txt, new RegExp(`1 nota\\(s\\) emitida\\(s\\), ${marcadas - 1} com problema`), txt);
  assert.doesNotMatch(txt, /Parei/);                             // as não confirmadas não param o lote
  assert.equal(gov.recebidos.length, antes + 1);
  assert.deepEqual(erros, []);
  await ctx.close();
});
