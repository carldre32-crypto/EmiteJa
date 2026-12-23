// Ponta a ponta da etapa 4 (cópia personalizada de NFS-e), com o programa empacotado e o Emissor Nacional falso.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const DOC = "44641193000135";
const TOMA = { doc: DOC, nome: "INSTITUTO PROGRAMADORES DO AMANHA", email: "antigo@instituto.org", fone: "3133334444", cMun: "3106200", cep: "30130011",
  logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" };
const ORIGINAL = { descricao: "SERVICOS DE ASSESSORIA CONTABIL REF. OUTUBRO/2026", valor: 1621, observacoes: "Pagamento ref. outubro/2026", retencao: 2, aliquota: 2,
  cTribNac: "070301", cNBS: "114022200", competencia: "2026-10-15", ibsCbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301" }, toma: TOMA };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav, original;
const pastaEmp = () => path.join(BASE, "dados", "empresas", ativa);
const notas = () => JSON.parse(fs.readFileSync(path.join(pastaEmp(), "notas.json"), "utf8"));
// impressão digital de todos os arquivos da pasta da nota original (XMLs, manifesto)
function digitais(reg) {
  const comp = (reg.competencia || reg.dhEmi).slice(0, 7);
  const dir = path.join(pastaEmp(), "homologacao", comp.slice(0, 4), comp, reg.chave);
  return Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex")]));
}

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv, { env: { EMITEJA_HOJE: "2027-12-31" } }));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", aliqIss: "2", fone: "9132428603",
    email: "BELEM@BLOISEOLIVEIRA.COM.BR", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" } });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  gov.modo = "normal"; gov.emit = null; gov.recebidos = [];
  original = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: ORIGINAL });
  assert.equal(original.status, "autorizada", original.erro || original.motivo);
  assert.match(gov.recebidos.at(-1).xml, /<cClassTrib>000001<\/cClassTrib>/);
  // depois da nota, o cadastro do tomador mudou (e-mail novo digitado)
  const t = await api("/api/tomadores/salvar", { tomador: { ...TOMA, email: "novo@instituto.org" }, empresa: ativa });
  assert.ok(t.ok !== false, t.erro);
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

async function tela() {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  return { pg, erros };
}

test("Cópia pelo histórico: escolhe campos, competência nova obrigatória, tomador do cadastro, classificação da empresa; original intacta", pular, async () => {
  const regAntes = notas().find((n) => n.chave === original.chave), arqAntes = digitais(regAntes);
  const { pg, erros } = await tela();
  await pg.click('nav.menu button[data-p="p-hist"]');
  await pg.click(`button[data-copiar="${original.chave}"]`);
  await pg.locator(`[data-copia="${original.chave}"]`).waitFor();
  await pg.uncheck('[data-copia] input[data-grupo="valor"]');
  await pg.uncheck('[data-copia] input[data-grupo="observacoes"]');
  assert.match(await pg.locator("[data-copia] [data-resumo-copia]").textContent(), /Será copiado: Descrição do serviço, Retenção e alíquota do ISS, .*Nunca copiado: Competência/);
  await pg.click("[data-preencher-copia]");                                   // sem competência: não deixa
  await pg.locator("[data-copia] .result.err", { hasText: "Informe a competência" }).waitFor();
  await pg.fill("#h-copia-comp", "2026-11-15");
  await pg.click("[data-preencher-copia]");
  await pg.locator(`[data-copia-ativa="${original.chave}"]`).waitFor();
  assert.equal(await pg.inputValue("#s-desc"), ORIGINAL.descricao);
  assert.equal(await pg.inputValue("#s-valor"), "");                          // não escolhido: vazio
  assert.equal(await pg.inputValue("#s-obs"), "");
  assert.equal(await pg.inputValue("#s-email"), "novo@instituto.org");        // do cadastro atual, não da nota
  assert.equal(await pg.inputValue("#s-comp-data"), "2026-11-15");
  assert.equal(await pg.inputValue("#s-ret"), "2");
  const avisos = await pg.locator("[data-copia-ativa] [data-aviso-copia]").allTextContents();
  assert.ok(avisos.some((a) => /cClassTrib 000001.*cClassTrib 200052/.test(a)), avisos.join(" | "));
  assert.ok(avisos.some((a) => /diferentes da nota antiga em: e-mail/.test(a)));
  // completa o valor e emite (teste)
  await pg.fill("#s-valor", "1700,00");
  await pg.click("#s-go");
  await pg.locator("#s-confirm dd", { hasText: "nota nova, número próprio" }).waitFor();
  await pg.check("#s-confirm [data-servico]");
  await pg.click("#s-confirm button.primary");
  await pg.locator("#s-result .result.ok").waitFor({ timeout: 20000 });
  assert.equal(await pg.locator("[data-copia-ativa]").count(), 0);
  assert.deepEqual(erros, []);
  await pg.close();

  const dps = gov.recebidos.at(-1).xml;
  assert.match(dps, /<dCompet>2026-11-15<\/dCompet>/); assert.match(dps, /<cClassTrib>200052<\/cClassTrib>/); assert.doesNotMatch(dps, /000001/);
  assert.match(dps, /<vServ>1700.00<\/vServ>/); assert.match(dps, /novo@instituto.org/); assert.match(dps, /<tpRetISSQN>2<\/tpRetISSQN>/);
  const l = notas(), nova = l.find((n) => n.origem === original.chave);
  assert.ok(nova); assert.notEqual(nova.chave, original.chave); assert.notEqual(nova.numero, regAntes.numero);
  assert.equal(nova.status, "autorizada"); assert.ok(nova.tentativas.length >= 1);
  // original e seus arquivos: iguais
  assert.deepEqual(l.find((n) => n.chave === original.chave), regAntes);
  assert.deepEqual(digitais(regAntes), arqAntes);
});

test("Lote do mês: sem competência não prepara; com competência copia só os grupos marcados e avisa cópias já feitas", pular, async () => {
  const { pg, erros } = await tela();
  await pg.click('nav.menu button[data-p="p-lote"]');
  await pg.locator('#l-grupos input[data-grupo="descricao"]').waitFor();
  const mes = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7);
  await pg.fill("#l-mes", mes);
  await pg.fill("#l-comp", "");
  await pg.click("#l-buscar");
  await pg.locator("[data-espera]").first().waitFor();
  assert.match(await pg.locator("[data-espera]").first().textContent(), /Informe a competência/);
  assert.match(await pg.locator("#l-rodape button").first().textContent(), /Nenhuma nota marcada/);
  await pg.uncheck('#l-grupos input[data-grupo="observacoes"]');
  await pg.fill("#l-comp", "2026-12-15"); await pg.locator("#l-comp").dispatchEvent("change");
  await pg.locator("[data-copiado]").first().waitFor();
  const cards = pg.locator(".lote-item");
  assert.equal(await cards.count(), 2);                                        // a original e a cópia feita no teste anterior
  const copiados = await pg.locator("[data-copiado]").allTextContents();
  assert.ok(copiados.every((t) => !/Informações complementares/.test(t)));
  assert.equal(await pg.locator(".lote-item", { hasText: "Já emitida de novo" }).count(), 1);   // a original já tem cópia: desmarcada
  assert.match(await pg.locator("#l-rodape button").first().textContent(), /Revisar e emitir 1 nota/);
  await pg.click("#l-rodape button.primary");
  await pg.click("[data-lote-servico-todas]");
  await pg.click("#l-rodape .confirm button.primary");
  await pg.locator("#l-rodape .result.ok").waitFor({ timeout: 30000 });
  assert.deepEqual(erros, []);
  await pg.close();
  const dps = gov.recebidos.at(-1).xml;
  assert.match(dps, /<dCompet>2026-12-15<\/dCompet>/); assert.doesNotMatch(dps, /<xInfComp>/); assert.match(dps, /REF. NOVEMBRO\/2026/);                                      // a cópia (competência 11) avança 1 mês no texto
  assert.match(dps, /<cClassTrib>200052<\/cClassTrib>/);
  const l = notas(); assert.equal(new Set(l.map((n) => n.chave)).size, l.length);   // cada cópia é uma nota nova
});

// ---------- ajustes finais da etapa 4 ----------
const copiar = (grupos, competencia, chave = original.chave) => api("/api/nfse/copiar", { empresa: ativa, grupos, competencia, itens: [{ chave }] });

test("Competência impossível é recusada na cópia e na emissão de cópia", pular, async () => {
  for (const c of ["2026-02-30", "2026-13-45", "", "2026-11"]) {
    const r = await copiar(["descricao"], c);
    assert.equal(r.ok, false, c); assert.match(r.erro, /competência válida/);
  }
  const n0 = gov.recebidos.length;
  const e = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, confirmarNovaCopia: true, dados: { ...ORIGINAL, competencia: "2026-02-30", ibsCbs: undefined } });
  assert.equal(e.ok, false); assert.match(e.erro, /competência válida/);
  const s = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, confirmarNovaCopia: true, dados: { ...ORIGINAL, competencia: undefined, ibsCbs: undefined } });
  assert.equal(s.ok, false); assert.match(s.erro, /competência válida/);
  assert.equal(gov.recebidos.length, n0);                                      // nada transmitido
});

test("Nota já copiada não é emitida de novo por engano (servidor exige confirmação explícita)", pular, async () => {
  const c = await copiar(["descricao", "valor", "tomador"], "2026-11-20");
  assert.ok(c.itens[0].jaCopiada.some((x) => x.tpAmb === 2));
  const n0 = gov.recebidos.length;
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, dados: c.itens[0].dados });
  assert.equal(r.ok, false); assert.match(r.erro, /já foi emitida de novo/);
  assert.equal(gov.recebidos.length, n0);
  // na tela, a cópia avulsa mostra o aviso e pede a marcação
  const { pg, erros } = await tela();
  await pg.click('nav.menu button[data-p="p-hist"]');
  await pg.click(`button[data-copiar="${original.chave}"]`);
  await pg.fill("#h-copia-comp", "2026-11-20"); await pg.click("[data-preencher-copia]");
  await pg.locator("[data-confirmar-nova-copia]").waitFor();
  assert.deepEqual(erros, []);
  await pg.close();
});

test("Tomador cadastrado com campo vazio: a cópia deixa vazio e avisa; retenção, alíquota e códigos só se escolhidos", pular, async () => {
  const lista = JSON.parse(fs.readFileSync(path.join(pastaEmp(), "tomadores.json"), "utf8")).find((t) => t.doc === DOC);
  const s = await api("/api/tomadores/salvar", { tomador: { ...lista, fone: "", origens: undefined, sugestoes: undefined }, empresa: ativa });
  assert.ok(s.ok !== false, s.erro);
  const c = (await copiar(["descricao", "valor", "tomador"], "2026-11-25")).itens[0];
  assert.equal(c.dados.toma.fone, undefined); assert.deepEqual(c.camposVazios, ["fone"]);
  assert.ok(c.avisos.some((a) => /Ficam vazios .*telefone/.test(a)));
  assert.equal(c.dados.retencao, undefined); assert.equal(c.dados.aliquota, undefined); assert.equal(c.dados.cNBS, undefined);
  assert.ok(c.avisos.some((a) => /ISS retido/.test(a)));
  // emite (confirmando nova cópia): DPS sem retenção, códigos e alíquota da empresa, classificação atual, número novo
  const antes = notas(), regOrig = antes.find((n) => n.chave === original.chave), arqOrig = digitais(regOrig);
  // Sem o grupo do ISS a retenção não é presumida: a emissão pede que a pessoa diga.
  const semRet = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, confirmarNovaCopia: true, dados: { ...c.dados, cNBS: "113022100" } });
  assert.equal(semRet.ok, false); assert.match(semRet.erro, /se o ISS é retido ou não/);
  // Sem os códigos copiados a nota ficaria com IBS/CBS e sem NBS (o governo recusaria, E0322): a cópia avisa e a emissão para.
  assert.ok(c.avisos.some((a) => /NBS .*obrigatório.*E0322/.test(a)), c.avisos.join(" | "));
  const enviadasAntes = gov.recebidos.length;
  const barrada = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, confirmarNovaCopia: true, dados: c.dados });
  assert.equal(barrada.ok, false); assert.match(barrada.erro, /Nenhuma nota foi enviada.*E0322/); assert.equal(gov.recebidos.length, enviadasAntes);
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, origem: original.chave, confirmarNovaCopia: true, dados: { ...c.dados, cNBS: "113022100", retencao: 1 } });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const dps = gov.recebidos.at(-1).xml;
  assert.match(dps, /<tpRetISSQN>1<\/tpRetISSQN>/); assert.match(dps, /<cNBS>113022100<\/cNBS>/); assert.match(dps, /<cTribNac>171901<\/cTribNac>/);
  assert.match(dps, /<cClassTrib>200052<\/cClassTrib>/); assert.match(dps, /<dCompet>2026-11-25<\/dCompet>/);
  assert.doesNotMatch(dps.match(/<toma>[\s\S]*?<\/toma>/)[0], /<fone>/);
  const depois = notas(), nova = depois.find((n) => n.chave === r.chave);
  assert.equal(nova.origem, original.chave); assert.ok(!antes.some((n) => n.numero === nova.numero && n.tpAmb === nova.tpAmb && n.status === "autorizada"));
  assert.equal(nova.tentativas.length, 1); assert.equal(nova.tentativas[0].resultado, "autorizada");
  assert.deepEqual(depois.find((n) => n.chave === original.chave), regOrig); assert.deepEqual(digitais(regOrig), arqOrig);
});

test("Lote: todas as cópias com exatamente a competência escolhida; item já copiado só sai se marcado de novo, com alerta", pular, async () => {
  const { pg, erros } = await tela();
  await pg.click('nav.menu button[data-p="p-lote"]');
  await pg.locator('#l-grupos input[data-grupo="descricao"]').waitFor();
  await pg.fill("#l-mes", new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7));
  await pg.fill("#l-comp", "2027-01-10"); await pg.locator("#l-comp").dispatchEvent("change");
  await pg.click("#l-buscar");
  await pg.locator("[data-copiado]").first().waitFor();
  const comps = await pg.locator("[data-competencia-item]").evaluateAll((l) => l.map((x) => x.dataset.competenciaItem));
  assert.ok(comps.length >= 3); assert.ok(comps.every((c) => c === "2027-01-10"), comps.join(","));
  assert.equal(await pg.locator(".lote-item input[type=date]").count(), 0);    // não se edita nota a nota
  // a original já foi copiada: desmarcada; marcando, aparece o alerta
  const cardOrig = pg.locator(".lote-item").filter({ hasText: "Já emitida de novo" }).first();
  assert.equal(await cardOrig.locator(".lote-topo input[type=checkbox]").isChecked(), false);
  await cardOrig.locator(".lote-topo input[type=checkbox]").check();
  assert.match(await cardOrig.locator("[data-nova-copia]").textContent(), /será emitida outra vez/);
  await cardOrig.locator(".lote-topo input[type=checkbox]").uncheck();
  // só as não copiadas saem, todas com 2027-01-10
  const n0 = gov.recebidos.length;
  const marcadas = await pg.locator(".lote-item .lote-topo input[type=checkbox]:checked").count();
  await pg.click("#l-rodape button.primary");
  await pg.click("[data-lote-servico-todas]");
  await pg.click("#l-rodape .confirm button.primary");
  await pg.locator("#l-rodape .result.ok").waitFor({ timeout: 60000 });
  assert.deepEqual(erros, []);
  await pg.close();
  const novos = gov.recebidos.slice(n0);
  assert.equal(novos.length, marcadas);
  assert.ok(novos.every((x) => /<dCompet>2027-01-10<\/dCompet>/.test(x.xml)));
});
