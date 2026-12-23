// Ponta a ponta da etapa 3 (tomadores com origem e data por campo), com o programa empacotado e o Emissor Nacional falso.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao, emitirConfirmandoIbsCbs } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const DOC = "44641193000135";
const TOMA = { doc: DOC, nome: "INSTITUTO PROGRAMADORES DO AMANHA", email: "contato@instituto.org", fone: "3133334444", cMun: "3106200", cep: "30130011",
  logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, A, nav;
const arqTomadores = (emp = ativa) => path.join(BASE, "dados", "empresas", emp, "tomadores.json");
const tomador = (emp = ativa) => JSON.parse(fs.readFileSync(arqTomadores(emp), "utf8")).find((t) => t.doc === DOC);
const emitirTeste = (toma = TOMA) => emitirConfirmandoIbsCbs(api, { empresa: ativa, tpAmb: 2, dados: { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, competencia: "2026-12-08", toma } });

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR" } });
  assert.ok(e.ok, e.erro); ativa = A = e.ativa;
  // cadastro ANTIGO, como o EmiteJá gravava antes (sem origens): telefone diferente, sem e-mail
  fs.writeFileSync(arqTomadores(), JSON.stringify([{ doc: DOC, nome: "INSTITUTO PROGRAMADORES DO AMANHA", fone: "3100000000", cep: "30130011", logradouro: "AFONSO PENA",
    numero: "2881", bairro: "FUNCIONARIOS", cMun: "3106200", ultimaNota: "2026-11-05T10:00:00-03:00" }]));
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

async function telaClientes() {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.waitForLoadState("networkidle");                                    // a tela termina de carregar antes de clicar
  await pg.click('nav.menu button[data-p="p-cli"]');
  await pg.locator(`#k-tom tr[data-doc="${DOC}"]`).waitFor();
  await pg.waitForLoadState("networkidle");
  return { pg, erros };
}
const origem = (pg, campo) => pg.locator(`#t-${campo}`).locator("xpath=ancestor::label").locator(".origem").textContent();

test("Cadastro antigo + NFS-e autorizada: preenche só o vazio, diferença vira sugestão, nada trocado", pular, async () => {
  gov.recebidos = []; gov.modo = "normal"; gov.emit = null;
  const r = await emitirTeste();
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const t = tomador();
  assert.equal(t.fone, "3100000000"); assert.equal(t.origens.fone, undefined);           // antigo, não trocado
  assert.equal(t.email, "contato@instituto.org"); assert.equal(t.origens.email.origem, "nota"); assert.equal(t.origens.email.nota.tpAmb, 2);
  assert.deepEqual(t.sugestoes.map((s) => [s.campo, s.valor, s.atual]), [["fone", "3133334444", "3100000000"]]);
  assert.equal(t.ultimaNota, r.dhEmi || t.ultimaNota);
  // os dados do tomador não foram parar no cadastro do prestador
  const est = await api("/api/estado");
  assert.equal(est.empresa.fone, "9132428603"); assert.equal(est.empresa.email, "BELEM@BLOISEOLIVEIRA.COM.BR"); assert.deepEqual(est.cadastro.sugestoes, []);
});

test("Tela de tomadores: origem e data por campo; aceitar e recusar sugestão", pular, async () => {
  // segunda nota com número diferente, para ter duas sugestões
  gov.dhProc = undefined;
  assert.equal((await emitirTeste({ ...TOMA, numero: "2900" })).status, "autorizada");
  const { pg, erros } = await telaClientes();
  assert.match(await pg.locator(`#k-tom tr[data-doc="${DOC}"] [data-sugestoes]`).textContent(), /2 dados para conferir/);
  await pg.click(`button[data-abrir="${DOC}"]`);
  await pg.locator("#t-sugestoes .linha").first().waitFor();
  assert.match(await origem(pg, "nome"), /Cadastro antigo, sem origem registrada/);
  assert.match(await origem(pg, "email"), /NFS-e nº \d+ \(teste\)/);
  assert.match(await pg.locator('#t-sugestoes [data-sugestao="fone"]').textContent(), /ambiente de teste/);
  await pg.click('#t-sugestoes [data-sugestao="fone"] button[data-acao="aceitar"]');
  await pg.locator('#t-sugestoes [data-sugestao="fone"]').waitFor({ state: "detached" });
  await pg.click('#t-sugestoes [data-sugestao="numero"] button[data-acao="recusar"]');
  await pg.locator("#t-sugestoes").waitFor({ state: "hidden" });
  assert.equal(await pg.inputValue("#t-fone"), "3133334444");
  assert.match(await origem(pg, "fone"), /NFS-e nº \d+ \(teste\) de .*, aceito em/);
  assert.deepEqual(erros, []);
  await pg.close();
  const t = tomador();
  assert.equal(t.fone, "3133334444"); assert.equal(t.origens.fone.origem, "nota"); assert.ok(t.origens.fone.aceitoEm);
  assert.equal(t.numero, "2881"); assert.equal(t.sugestoesRecusadas.at(-1).campo, "numero");
  // a mesma diferença recusada não volta
  assert.equal((await emitirTeste({ ...TOMA, numero: "2900" })).status, "autorizada");
  assert.deepEqual(tomador().sugestoes, []);
});

test("Edição manual e consulta pública na ficha: só o mudado ganha origem; consulta só preenche o vazio", pular, async () => {
  const { pg, erros } = await telaClientes();
  await pg.route("**/api/cnpj/**", (rt) => rt.fulfill({ contentType: "application/json",
    body: JSON.stringify({ razao: "INSTITUTO PROGRAMADORES DO AMANHA LTDA", email: "", fone: "3133334444", cep: "30130011", logradouro: "AVENIDA AFONSO PENA", numero: "2881", complemento: "ANDAR 3", bairro: "FUNCIONARIOS", cMun: "3106200", situacao: "ATIVA" }) }));
  await pg.click(`button[data-abrir="${DOC}"]`);
  await pg.locator("#t-nome").waitFor();
  await pg.fill("#t-numero", "2881A");                                        // digitado
  await pg.click("#t-consultar");
  await pg.locator("#t-consulta-dif .linha").first().waitFor();
  assert.equal(await pg.inputValue("#t-complemento"), "ANDAR 3");             // vazio: preenchido
  assert.equal(await pg.inputValue("#t-logradouro"), "AFONSO PENA");          // preenchido: não trocado
  assert.equal(await pg.inputValue("#t-numero"), "2881A");                    // digitado agora: não trocado
  assert.deepEqual((await pg.locator("#t-consulta-dif .linha").evaluateAll((l) => l.map((x) => x.dataset.campo))).sort(), ["logradouro", "nome", "numero"]);
  await pg.click('#t-consulta-dif .linha[data-campo="nome"] button');
  await pg.click("#t-save");
  await pg.locator("#t-msg", { hasText: "Salvo." }).waitFor();
  assert.match(await origem(pg, "numero"), /Digitado por/);
  assert.match(await origem(pg, "complemento"), /Consulta pública do CNPJ em/);
  assert.deepEqual(erros, []);
  await pg.close();
  const t = tomador();
  assert.equal(t.origens.numero.origem, "manual"); assert.equal(t.origens.complemento.origem, "importacao"); assert.equal(t.origens.nome.origem, "importacao");
  assert.equal(t.origens.fone.origem, "nota"); assert.equal(t.origens.email.origem, "nota");     // não mexidos: origem preservada
  assert.equal(t.logradouro, "AFONSO PENA"); assert.equal(t.origens.logradouro, undefined);
});

test("Tela velha não desfaz mudança feita depois que ela abriu", pular, async () => {
  const { pg } = await telaClientes();
  await pg.click(`button[data-abrir="${DOC}"]`);
  await pg.locator("#t-nome").waitFor();
  // outra tela muda o e-mail enquanto esta está aberta
  const o = await api("/api/tomadores/salvar", { tomador: { ...tomador(), email: "novo@instituto.org" }, empresa: ativa });
  assert.ok(o.ok !== false, o.erro);
  await pg.fill("#t-bairro", "SAVASSI");
  await pg.click("#t-save");
  await pg.locator("#t-msg", { hasText: "Salvo." }).waitFor();
  await pg.close();
  const t = tomador();
  assert.equal(t.email, "novo@instituto.org"); assert.equal(t.bairro, "SAVASSI");
});

test("Emissão: trocar o CPF/CNPJ limpa os dados do cliente anterior; CEP não troca o código IBGE sozinho", pular, async () => {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.route("**/api/cnpj/**", (rt) => rt.fulfill({ contentType: "application/json", body: JSON.stringify({ razao: "OUTRO CLIENTE LTDA", cep: "66000000", logradouro: "RUA A", numero: "10", bairro: "CENTRO", cMun: "1501402", situacao: "ATIVA" }) }));
  await pg.route("**/api/cep/**", (rt) => rt.fulfill({ contentType: "application/json", body: JSON.stringify({ logradouro: "RUA B", bairro: "CENTRO", cMun: "1500800", uf: "PA" }) }));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]');
  await abrirSecao(pg, 2);
  await pg.locator(`#s-tomador option[value="${DOC}"]`).waitFor({ state: "attached" });
  await pg.selectOption("#s-tomador", DOC);
  assert.equal(await pg.inputValue("#s-email"), "novo@instituto.org");
  await pg.fill("#s-doc", "11222333000181"); await pg.locator("#s-doc").blur();
  await pg.waitForFunction(() => document.querySelector("#s-nome").value === "OUTRO CLIENTE LTDA");
  assert.equal(await pg.inputValue("#s-email"), "");                          // e-mail do cliente anterior não ficou
  assert.equal(await pg.inputValue("#s-fone"), "");
  assert.equal(await pg.inputValue("#s-cmun"), "1501402");
  await pg.fill("#s-cep", "66000001"); await pg.locator("#s-cep").blur();
  await pg.locator('#s-toma-dif .linha[data-campo="cMun"]').waitFor();
  assert.equal(await pg.inputValue("#s-cmun"), "1501402");                    // não trocado sozinho
  assert.match(await pg.locator("#s-toma-dif").textContent(), /código IBGE/);
  assert.deepEqual(erros, []);
  await pg.close();
});

test("Troca de empresa: tomadores de uma empresa não aparecem nem mudam na outra", pular, async () => {
  const antes = tomador(A);
  const nova = await api("/api/empresas/nova", {});
  assert.ok(nova.ok, nova.erro); const B = nova.ativa; ativa = B;
  const lista = await api("/api/tomadores");
  assert.deepEqual(Object.values(lista).filter((x) => x && x.doc), []);
  const s = await api("/api/tomadores/sugestao", { acao: "aceitar", doc: DOC, campo: "fone", valor: "3133334444", empresa: B });
  assert.equal(s.ok, false); assert.match(s.erro, /não encontrado nesta empresa/);
  const v = await api("/api/tomadores/salvar", { tomador: { doc: DOC, email: "x@y.z" }, empresa: A });       // tela ainda na empresa A
  assert.equal(v.ok, false); assert.match(v.erro, /empresa selecionada mudou/);
  assert.equal(fs.existsSync(arqTomadores(B)) ? JSON.parse(fs.readFileSync(arqTomadores(B), "utf8")).length : 0, 0);
  const volta = await api("/api/empresas/usar", { id: A });
  assert.ok(volta.ok, volta.erro); ativa = A;
  assert.deepEqual(tomador(A), antes);
});

test("O CNPJ da própria empresa nunca entra como tomador", pular, async () => {
  const r = await api("/api/tomadores/salvar", { tomador: { doc: CNPJ, nome: "EMPRESA DE TESTE" }, empresa: ativa });
  assert.equal(r.ok, false); assert.match(r.erro, /própria empresa/);
  assert.equal((await emitirTeste({ ...TOMA, doc: CNPJ, nome: "EMPRESA DE TESTE" })).status, "autorizada");
  assert.ok(!JSON.parse(fs.readFileSync(arqTomadores(), "utf8")).some((t) => t.doc === CNPJ));
});

// ---------- verificações finais da etapa 3 ----------
test("Recusa e depois edição manual: o recusado não volta, valor novo sugere e aceitar não deixa resíduo", pular, async () => {
  // número 2900 foi recusado antes e depois a pessoa digitou 2881A à mão
  assert.equal(tomador().numero, "2881A"); assert.ok(tomador().sugestoesRecusadas.some((r) => r.campo === "numero" && r.valor === "2900"));
  assert.equal((await emitirTeste({ ...TOMA, numero: "2900" })).status, "autorizada");
  assert.deepEqual(tomador().sugestoes.filter((s) => s.campo === "numero"), []);
  assert.equal((await emitirTeste({ ...TOMA, numero: "3000" })).status, "autorizada");
  assert.deepEqual(tomador().sugestoes.filter((s) => s.campo === "numero").map((s) => s.valor), ["3000"]);
  const { pg, erros } = await telaClientes();
  await pg.click(`button[data-abrir="${DOC}"]`);
  await pg.click('#t-sugestoes [data-sugestao="numero"] button[data-acao="aceitar"]');
  await pg.locator('#t-sugestoes [data-sugestao="numero"]').waitFor({ state: "detached" });
  assert.equal(await pg.inputValue("#t-numero"), "3000");
  assert.deepEqual(erros, []);
  await pg.close();
  const t = tomador();
  assert.equal(t.numero, "3000"); assert.deepEqual(t.sugestoes.filter((s) => s.campo === "numero"), []);
  assert.ok(!t.sugestoesRecusadas.some((r) => r.campo === "numero" && r.valor === "3000"));
  // a mesma nota de novo: nada a conferir
  assert.equal((await emitirTeste({ ...TOMA, numero: "3000" })).status, "autorizada");
  assert.deepEqual(tomador().sugestoes.filter((s) => s.campo === "numero"), []);
});

test("Ficha do tomador: CEP não sobrescreve logradouro nem código IBGE", pular, async () => {
  const { pg, erros } = await telaClientes();
  await pg.route("**/api/cep/**", (rt) => rt.fulfill({ contentType: "application/json", body: JSON.stringify({ logradouro: "RUA OUTRA", bairro: "CENTRO", cMun: "3100104", uf: "MG" }) }));
  await pg.click(`button[data-abrir="${DOC}"]`);
  await pg.locator("#t-nome").waitFor();
  await pg.fill("#t-cep", "30130099"); await pg.locator("#t-cep").blur();
  await pg.locator('#t-consulta-dif .linha[data-campo="cMun"]').waitFor();
  assert.equal(await pg.inputValue("#t-cMun"), "3106200"); assert.equal(await pg.inputValue("#t-logradouro"), "AFONSO PENA");
  assert.deepEqual(erros, []);
  await pg.close();
  assert.equal(tomador().cMun, "3106200");                                    // nada salvo
});

test("Troca de empresa: mesmo CPF/CNPJ em outra empresa é outro cadastro; a tela de Clientes só mostra os da empresa selecionada", pular, async () => {
  const antes = tomador(A);
  const B = (await api("/api/empresas/nova", {})).ativa; ativa = B;
  const s = await api("/api/tomadores/salvar", { tomador: { doc: DOC, nome: "CADASTRO DA EMPRESA B", fone: "1100000000" }, empresa: B });
  assert.ok(Array.isArray(Object.values(s)), s.erro);
  assert.equal(tomador(B).nome, "CADASTRO DA EMPRESA B"); assert.deepEqual(tomador(A), antes);
  const { pg } = await telaClientes();
  await pg.click(`button[data-abrir="${DOC}"]`);
  assert.equal(await pg.inputValue("#t-nome"), "CADASTRO DA EMPRESA B");
  // a tela continua na empresa B: salvar não alcança a A
  await pg.fill("#t-email", "b@empresa.b"); await pg.click("#t-save");
  await pg.locator("#t-msg", { hasText: "Salvo." }).waitFor();
  await pg.close();
  assert.deepEqual(tomador(A), antes); assert.equal(tomador(B).email, "b@empresa.b");
  ativa = A; assert.ok((await api("/api/empresas/usar", { id: A })).ok);
  const { pg: pg2 } = await telaClientes();
  await pg2.click(`button[data-abrir="${DOC}"]`);
  assert.equal(await pg2.inputValue("#t-nome"), antes.nome); assert.notEqual(await pg2.inputValue("#t-email"), "b@empresa.b");
  await pg2.close();
});
