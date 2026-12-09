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
  cNBS: "113022100", competencia: "2026-10-15", ibsCbs: { cst: "000", cClassTrib: "000001" }, toma: TOMA };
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
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, cTribNac: "171901", aliqIss: "2", fone: "9132428603",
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
  await pg.click("#l-rodape .confirm button.primary");
  await pg.locator("#l-rodape .result.ok").waitFor({ timeout: 30000 });
  assert.deepEqual(erros, []);
  await pg.close();
  const dps = gov.recebidos.at(-1).xml;
  assert.match(dps, /<dCompet>2026-12-15<\/dCompet>/); assert.doesNotMatch(dps, /<xInfComp>/); assert.match(dps, /REF. NOVEMBRO\/2026/);                                      // a cópia (competência 11) avança 1 mês no texto
  assert.match(dps, /<cClassTrib>200052<\/cClassTrib>/);
  const l = notas(); assert.equal(new Set(l.map((n) => n.chave)).size, l.length);   // cada cópia é uma nota nova
});
