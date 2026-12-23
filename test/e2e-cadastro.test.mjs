// Ponta a ponta da etapa 2 (cadastro do prestador com origem e data), com o programa empacotado e o Emissor Nacional falso.
// O Emissor falso devolve na NFS-e o grupo emit com os dados do Cadastro Nacional, como o real (nota 9).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, emitirConfirmandoIbsCbs } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const CADASTRO_NACIONAL = { razao: "EMPRESA DE TESTE", logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675",
  fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR" };
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, competencia: "2026-12-08",
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS", fone: "3133334444", email: "tomador@exemplo.com" } };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;
const config = () => JSON.parse(fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "config.json"), "utf8"));
const emitirTeste = () => emitirConfirmandoIbsCbs(api, { empresa: ativa, tpAmb: 2, dados: DADOS }); // teste de cadastro: nota de 2026 sem IBS/CBS, confirmada
const prestDaUltimaDps = () => gov.recebidos.at(-1).xml.match(/<prest>[\s\S]*?<\/prest>/)[0];

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  // cadastro digitado com o telefone errado (o da nota 55) e sem e-mail
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", fone: "9132412526", email: "",
    logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675" } });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

async function telaConfig() {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-cfg"]');
  await pg.locator("#e-razao").waitFor();
  return { pg, erros };
}
const origemNaTela = (pg, campo) => pg.locator(`#e-${campo}`).locator("xpath=ancestor::label").locator(".origem").textContent();

test("Campo digitado ganha origem e data; NFS-e autorizada só sugere, nunca troca", pular, async () => {
  let est = await api("/api/estado");
  assert.equal(est.cadastro.origens.fone.origem, "manual"); assert.ok(est.cadastro.origens.fone.em);
  assert.equal(est.cadastro.origens.email, null);

  gov.recebidos = []; gov.modo = "normal"; gov.emit = CADASTRO_NACIONAL; gov.dhProc = new Date(Date.now() + 60000).toISOString();
  const r = await emitirTeste();
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  assert.match(prestDaUltimaDps(), /<fone>9132412526<\/fone>/);            // a DPS usou o cadastro como estava
  assert.doesNotMatch(prestDaUltimaDps(), /<email>/);

  const cfg = config();
  assert.equal(cfg.empresa.fone, "9132412526"); assert.equal(cfg.empresa.email, "");   // nada trocado sozinho
  est = await api("/api/estado");
  assert.deepEqual(est.cadastro.sugestoes.map((s) => [s.campo, s.tipo, s.valor]).sort(), [["email", "vazio", "BELEM@BLOISEOLIVEIRA.COM.BR"], ["fone", "conflito", "9132428603"]]);
  // dados do tomador nunca viram sugestão do prestador
  assert.ok(!est.cadastro.sugestoes.some((s) => /3133334444|tomador@/.test(s.valor)));
});

test("Tela: mostra origem e sugestões; aceitar grava Cadastro Nacional com a nota; recusar não volta", pular, async () => {
  const { pg, erros } = await telaConfig();
  assert.match(await origemNaTela(pg, "fone"), /Digitado/);
  await pg.locator('#e-sugestoes [data-sugestao="fone"]').waitFor();
  assert.equal(await pg.locator("#e-sugestoes .linha").count(), 2);
  await pg.click('#e-sugestoes [data-sugestao="fone"] button[data-acao="aceitar"]');
  await pg.locator('#e-sugestoes [data-sugestao="fone"]').waitFor({ state: "detached" });
  await pg.click('#e-sugestoes [data-sugestao="email"] button[data-acao="recusar"]');
  await pg.locator("#e-sugestoes").waitFor({ state: "hidden" });
  assert.equal(await pg.inputValue("#e-fone"), "9132428603");
  assert.match(await origemNaTela(pg, "fone"), /Cadastro Nacional, NFS-e nº \d+ \(teste\)/);
  assert.deepEqual(erros, []);
  await pg.close();

  const e = config().empresa;
  assert.equal(e.fone, "9132428603"); assert.equal(e.origens.fone.origem, "cadastro_nacional"); assert.ok(e.origens.fone.nota.chave); assert.ok(e.origens.fone.aceitoEm);
  assert.equal(e.email, ""); assert.equal(e.sugestoesRecusadas.at(-1).campo, "email");

  // próxima nota: DPS com o telefone novo; e-mail recusado não volta a ser sugerido
  gov.dhProc = new Date(Date.now() + 120000).toISOString();
  const r = await emitirTeste();
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  assert.match(prestDaUltimaDps(), /<fone>9132428603<\/fone>/);
  assert.deepEqual((await api("/api/estado")).cadastro.sugestoes, []);
});

test("Tela: digitar e salvar marca 'Digitado'; salvar sem mexer não muda a origem", pular, async () => {
  const { pg, erros } = await telaConfig();
  await pg.fill("#e-email", "BELEM@BLOISEOLIVEIRA.COM.BR");
  await pg.click("#e-save");
  await pg.locator("#e-msg", { hasText: "Salvo." }).waitFor();
  await pg.waitForFunction(() => /Digitado por/.test(document.querySelector("#e-email").closest("label").querySelector(".origem")?.textContent || ""));
  // salvar de novo sem mexer: a origem do telefone continua Cadastro Nacional
  await pg.click("#e-save");
  await pg.locator("#e-msg", { hasText: "Salvo." }).waitFor();
  assert.deepEqual(erros, []);
  await pg.close();
  const e = config().empresa;
  assert.equal(e.origens.email.origem, "manual"); assert.equal(e.origens.fone.origem, "cadastro_nacional");
  const r = await emitirTeste();
  assert.match(prestDaUltimaDps(), /<fone>9132428603<\/fone><email>BELEM@BLOISEOLIVEIRA.COM.BR<\/email>/);
  assert.equal(r.status, "autorizada");
});

test("A tela não pode forjar origem nem sugestão", pular, async () => {
  const antes = config().empresa;
  const r = await api("/api/empresa", { empresa: { ...antes, origens: { fone: { origem: "cadastro_nacional", em: "2030-01-01" } }, sugestoes: [{ campo: "razao", valor: "X" }] },
    origensTela: { razao: { origem: "cadastro_nacional" } } });
  assert.ok(r.ok, r.erro);
  const e = config().empresa;
  assert.deepEqual(e.origens.fone, antes.origens.fone); assert.deepEqual(e.sugestoes, []);
  const a = await api("/api/empresa/sugestao", { acao: "aceitar", campo: "razao", valor: "X", empresa: ativa });
  assert.equal(a.ok, false); assert.match(a.erro, /não existe mais/);
  const b = await api("/api/empresa/sugestao", { acao: "aceitar", campo: "cTribNac", valor: "1", empresa: ativa });
  assert.equal(b.ok, false); assert.match(b.erro, /Campo inválido/);
});

test("Consulta pública do CNPJ na tela: só preenche campo vazio; diferença aparece para escolher; origem 'consulta pública'", pular, async () => {
  const { pg, erros } = await telaConfig();
  // a consulta na internet é trocada por uma resposta fixa (o teste não sai do computador)
  await pg.route("**/api/cnpj/**", (rt) => rt.fulfill({ contentType: "application/json",
    body: JSON.stringify({ razao: "EMPRESA DE TESTE LTDA", fantasia: "", ie: "151234567", cep: "66093675", logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", complemento: "", bairro: "MARCO", fone: "9130000000", email: "", situacao: "ATIVA" }) }));
  await pg.focus("#e-cnpj"); await pg.locator("#e-cnpj").blur();
  await pg.locator("#e-cnpj-dif .linha").first().waitFor();
  assert.equal(await pg.inputValue("#e-ie"), "151234567");                     // estava vazio: preenchido
  assert.equal(await pg.inputValue("#e-fone"), "9132428603");                  // estava preenchido: não trocado
  assert.equal(await pg.inputValue("#e-razao"), "EMPRESA DE TESTE");
  assert.equal(await pg.locator("#e-cnpj-dif .linha").count(), 2);             // razão e telefone diferentes
  await pg.locator("#e-cnpj-dif .linha", { hasText: "Razão social" }).locator("button").click();
  assert.equal(await pg.inputValue("#e-razao"), "EMPRESA DE TESTE LTDA");
  await pg.click("#e-save");
  await pg.locator("#e-msg", { hasText: "Salvo." }).waitFor();
  assert.deepEqual(erros, []);
  await pg.close();
  const e = config().empresa;
  assert.equal(e.origens.ie.origem, "importacao"); assert.equal(e.origens.razao.origem, "importacao");
  assert.equal(e.fone, "9132428603"); assert.equal(e.origens.fone.origem, "cadastro_nacional");
});

test("CEP da empresa: mudar o CEP confere o endereço mesmo com logradouro preenchido, sem trocar sozinho", pular, async () => {
  const { pg, erros } = await telaConfig();
  await pg.route("**/api/cep/**", (rt) => rt.fulfill({ contentType: "application/json", body: JSON.stringify({ logradouro: "TRAVESSA NOVA", bairro: "MARCO", cMun: "1501402", uf: "PA" }) }));
  const antes = config().empresa.origens.logradouro;
  await pg.fill("#e-cep", "66093999"); await pg.locator("#e-cep").blur();
  await pg.locator('#e-cnpj-dif .linha[data-campo="logradouro"]').waitFor();
  assert.equal(await pg.inputValue("#e-logradouro"), "AVENIDA ROMULO MAIORANA");
  assert.equal(await pg.locator('#e-cnpj-dif .linha[data-campo="bairro"]').count(), 0);     // igual: nada a escolher
  await pg.fill("#e-cep", "66093675");                                         // volta o CEP: nada salvo de diferente
  await pg.click("#e-save");
  await pg.locator("#e-msg", { hasText: "Salvo." }).waitFor();
  assert.deepEqual(erros, []);
  await pg.close();
  assert.deepEqual(config().empresa.origens.logradouro, antes);              // origem do campo não alterado preservada
});

test("Prestador: NFS-e antiga processada depois de uma mais nova não gera sugestão nem troca nada", pular, async () => {
  const antes = config().empresa;
  gov.emit = { ...CADASTRO_NACIONAL, fone: "9100000001", email: "ANTIGO@EXEMPLO.COM" };
  gov.dhProc = "2026-01-10T10:00:00-03:00";                                   // muito antes dos dados atuais
  assert.equal((await emitirTeste()).status, "autorizada");
  const e = config().empresa;
  assert.equal(e.fone, antes.fone); assert.equal(e.email, antes.email); assert.deepEqual(e.origens, antes.origens);
  assert.ok(!(e.sugestoes || []).some((s) => ["fone", "email"].includes(s.campo)));
  gov.emit = null; gov.dhProc = undefined;
});
