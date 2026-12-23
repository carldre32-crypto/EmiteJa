// Correções da auditoria do PR 27 (23/12/2026), pelo programa empacotado e um Emissor Nacional FALSO no próprio computador:
// queda no meio do envio, pasta indisponível, requisitos por nota, declaração vencida ou revogada na fila, exceção de NBS e o uso indevido dela,
// cópia de nota antiga e a tela. Nenhuma nota real é transmitida.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { AQUI, chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, declararReducao, emMeses, abrirSecao } from "./e2e-comum.mjs";

const PURO = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0", aliqIss: "2",
  cTribNac: "171901", cTribMun: "", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", logradouro: "AVENIDA TESTE", numero: "1", bairro: "MARCO", cep: "66093675" };
const NORMAL = { ...PURO, crt: 3 }, FORA = "113021100"; // NBS de outro item do Anexo VIII, com as mesmas classificações
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1000, competencia: "2026-12-01", toma: { doc: "44641193000135", nome: "TOMADOR", cMun: "1501402", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" } };
const REQS = { profissaoListada: true, prestadoPelosSocios: true };
const EXC = { cTribNac: "171901", nbs: FORA, justificativa: "Consultoria contábil prestada junto com a escrituração do cliente", responsavel: "Contador de Teste", registro: "CRC-PA 012345/O-7", confirmar: true };
let srv, P, api, ativa, nav, R;
const pasta = () => path.join(P.BASE, "dados", "empresas", ativa), arqNotas = () => path.join(pasta(), "notas.json");
const notas = () => JSON.parse(fs.readFileSync(arqNotas(), "utf8")), nota = (chave) => notas().find((n) => n.chave === chave);
const mudarNota = (chave, fn) => { const l = notas(); fn(l.find((n) => n.chave === chave)); fs.writeFileSync(arqNotas(), JSON.stringify(l)); };
const dirNota = (n) => path.join(pasta(), n.tpAmb === 1 ? "producao" : "homologacao", "2026", "2026-12", n.chave);
const salvar = async (emp) => { const e = await api("/api/empresa", { empresa: emp }); assert.ok(e.ok, e.erro); ativa = e.ativa; };
const emitir = (dados = {}, mais = {}) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: { ...DADOS, ...dados }, ...mais });
const cru = (corpo) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, semPrevia: true, ...corpo });
const ver = (dados = {}, tpAmb = 2) => api("/api/nfse/visualizar", { empresa: ativa, tpAmb, dados: { ...DADOS, ...dados } });
const excecao = (mais = {}) => api("/api/empresa/excecao-nbs", { empresa: ativa, ...EXC, ...mais });
const abrir = async (base) => { const p = await abrirPrograma(srv, { base }); const c = await p.api("/api/certificado", base ? { senha: "teste" } : { pfxBase64: pfxDeTeste(), senha: "teste" }); assert.ok(c.ok, c.erro); return p; };
const matar = (p) => new Promise((ok) => { p.prog.on("exit", ok); p.prog.kill("SIGKILL"); });
const nfseDe = (xml, n) => { const chave = ("1501402" + "2" + CNPJ + String(n).padStart(28, "9")).slice(0, 50); return { chave, nfse: `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><cStat>100</cStat>${xml.replace(/^<\?xml[^>]*\?>/, "")}</infNFSe></NFSe>` }; };
// tira o acesso à pasta das notas (como a rede que cai): no lugar dela fica um arquivo
const semPasta = () => { const h = path.join(pasta(), "homologacao"); if (fs.existsSync(h)) fs.renameSync(h, h + "-x"); fs.writeFileSync(h, ""); };
const voltaPasta = () => { const h = path.join(pasta(), "homologacao"); fs.rmSync(h); if (fs.existsSync(h + "-x")) fs.renameSync(h + "-x", h); };
// declaração já vencida, gravada pelo mesmo caminho do programa: não há como emitir uma assim pela rota
const declararHa13Meses = () => {
  const em = new Date(Date.now() - 395 * 864e5), dia = (n) => new Date(em.getTime() + n * 864e5).toISOString().slice(0, 10);
  const d = R.montarDeclaracao({ cClassTrib: "200052", requisitos: { ...REQS, sociosHabilitados: true, semSocioPj: true, naoSociaDePj: true, semOutraAtividade: true }, responsavel: EXC.responsavel, registro: EXC.registro, inicio: dia(0), fim: dia(360) }, "teste", em);
  R.criarStore(P.BASE).registrarHistorico("beneficio", "200052", () => d, "teste");
};
const segurada = () => new Promise((ok) => { gov.modo = "segurar"; gov.aoReceber = ok; });

before(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-corr-")), "r.cjs");
  await build({ stdin: { contents: 'export { criarStore } from "./src/store.js"; export { montarDeclaracao } from "./src/beneficio.js";', resolveDir: path.join(AQUI, ".."), loader: "js" }, bundle: true, platform: "node", format: "cjs", outfile: out, logLevel: "error" });
  R = createRequire(import.meta.url)(out);
  srv = await emissorFalso(); P = await abrir(); api = P.api;
  if (chromium) nav = await chromium.launch();
});
after(async () => { P?.prog.kill(); srv?.close(); await nav?.close(); });
beforeEach(() => Object.assign(gov, { modo: "normal", recusas: [], completa: true, consulta: null, aoAutorizar: null, aoRecusar: null }));

// ---------- 3.1 e 3.2 ----------
test("3.1: programa derrubado entre o envio e a resposta: o XML transmitido já está no disco, nada é reenviado e a consulta recupera a nota", async () => {
  await salvar(PURO);
  for (const achou of [true, false]) {
    const espera = segurada(), envio = emitir({ descricao: "SERVICO QUEDA " + achou }).catch(() => {});
    const soltar = await espera, enviado = gov.recebidos.at(-1).xml, n = gov.recebidos.length;
    await matar(P); await envio; soltar();
    const reg = notas().find((x) => x.status === "pendente"), t = reg.tentativas.at(-1);
    assert.equal(t.resultado, "enviando"); assert.equal(fs.readFileSync(path.join(dirNota(reg), t.arquivo), "utf8"), enviado, "o arquivo é exatamente o que saiu");
    mudarNota(reg.chave, (x) => (x.enviandoDesde = new Date(Date.now() - 4 * 60e3).toISOString()));
    P = await abrir(P.BASE); api = P.api;
    if (achou) {
      gov.consulta = nfseDe(enviado, 901);
      const outra = await emitir({ descricao: "OUTRO SERVICO" }); assert.match(outra.erro, /Nenhuma nota nova foi enviada.*FOI autorizada/);
      const r = nota(reg.chave); assert.equal(r.status, "autorizada"); assert.equal(r.tentativas.at(-1).resultado, "autorizada");
      assert.equal(fs.readFileSync(path.join(dirNota(r), "dps-autorizada.xml"), "utf8"), enviado);
    } else {
      const c = await api("/api/nfe/consultar", { chave: reg.chave }); assert.equal(c.status, "rejeitada"); assert.equal(c.tentativas.at(-1).resultado, "nao_recebida");
      assert.equal(fs.readFileSync(path.join(dirNota(reg), t.arquivo), "utf8"), enviado, "o XML original fica");
      const de_novo = await emitir(); assert.equal(de_novo.status, "autorizada"); assert.equal(de_novo.numero, reg.numero);
    }
    assert.equal(gov.recebidos.length, achou ? n : n + 1);
    gov.consulta = null;
  }
});

test("3.2: sem conseguir gravar antes do envio, nada é transmitido e o número continua livre", async () => {
  await salvar(PURO); const n = gov.recebidos.length;
  semPasta(); const r = await emitir(); voltaPasta();
  assert.equal(gov.recebidos.length, n); assert.equal(r.status, "nao_enviada", r.erro); assert.match(r.motivo, /Não consegui assinar e gravar a DPS.*NÃO foi enviada; o número continua livre/);
  const r2 = await emitir(); assert.equal(r2.status, "autorizada", r2.erro || r2.motivo); assert.equal(r2.numero, r.numero);
});

test("3.2: autorizada pelo governo e sem conseguir gravar a resposta: aviso claro, nota pendente, nenhuma duplicada, consulta resolve", async () => {
  await salvar(PURO); const n = gov.recebidos.length;
  gov.aoAutorizar = semPasta;
  const r = await emitir(); gov.aoAutorizar = null; voltaPasta();
  assert.equal(r.status, "pendente", r.erro); assert.match(r.mensagem, /AUTORIZOU a NFS-e \(chave \w+\), mas não consegui gravar.*Não emita de novo.*Consultar/); assert.doesNotMatch(r.mensagem, /undefined|\[object/);
  const reg = nota(r.chave); assert.equal(reg.status, "pendente"); assert.ok(reg.chaveNfse);
  gov.consulta = { chave: reg.chaveNfse, nfse: nfseDe(gov.recebidos.at(-1).xml, 902).nfse };
  const c = await api("/api/nfe/consultar", { chave: r.chave }); assert.equal(c.status, "autorizada", c.erro); assert.equal(c.nNFSe, "902");
  assert.equal(gov.recebidos.length, n + 1);
});

// ---------- 3.4 ----------
test("3.4: requisito que depende da nota: sem confirmar todos, não sai; confirmado, fica gravado na nota com quem e quando", async () => {
  await salvar(NORMAL); assert.ok((await declararReducao(api, ativa)).ok);
  const n = gov.recebidos.length, v = await ver(); assert.deepEqual(v.servico.requisitos.map((r) => r.id), Object.keys(REQS));
  for (const requisitosNota of [undefined, {}, { profissaoListada: true }, { ...REQS, prestadoPelosSocios: "true" }, { ...REQS, profissaoListada: false }]) {
    const r = await cru({ dados: DADOS, previa: v.chave, confirmarServico: true, requisitosNota });
    assert.equal(r.codigo, "confirmar-requisitos", JSON.stringify(requisitosNota)); assert.match(r.erro, /^Nenhuma nota foi enviada\. A redução depende do cliente/);
  }
  assert.equal(gov.recebidos.length, n);
  const r = await cru({ dados: DADOS, previa: v.chave, confirmarServico: true, requisitosNota: REQS }); assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const c = nota(r.chave).reducaoAplicada.confirmadosNaNota; assert.deepEqual(c.itens.map((i) => i.id), Object.keys(REQS)); assert.ok(c.por && c.em);
  // a confirmação de uma nota não passa para a seguinte
  assert.equal((await cru({ dados: DADOS, previa: (await ver()).chave, confirmarServico: true })).codigo, "confirmar-requisitos");
  // no DAS a redução não muda o imposto: nada é perguntado
  await salvar(PURO); assert.deepEqual((await ver()).servico.requisitos, []);
});

// ---------- 3.6 ----------
test("3.6: a rota recusa mais de 12 meses e revogar para na hora, com o histórico guardado; vencida não emite", async () => {
  await salvar(NORMAL);
  assert.match((await declararReducao(api, ativa, { fim: emMeses(13) })).erro, /no máximo 12 meses a partir da emissão/);
  const d = await declararReducao(api, ativa); assert.ok(d.ok, d.erro); assert.equal(d.beneficio.atual.vence, emMeses(11)); assert.equal(d.beneficio.atual.problema, "");
  const v = await ver(), n = gov.recebidos.length, linhas = d.beneficio.historico.length;
  const rev = await api("/api/empresa/beneficio", { empresa: ativa, cClassTrib: "200052", remover: true }); assert.ok(rev.ok, rev.erro);
  assert.equal(rev.beneficio.atual, null); assert.equal(rev.beneficio.historico.length, linhas + 1); assert.ok(rev.beneficio.historico.at(-2).declaracao);
  assert.match((await cru({ dados: DADOS, previa: v.chave, confirmarServico: true, requisitosNota: REQS })).erro, /não há declaração/);
  declararHa13Meses();
  assert.match((await emitir({ competencia: new Date(Date.now() - 95 * 864e5).toISOString().slice(0, 10) })).erro, /venceu em .* não fundamenta novas reduções/);
  assert.match((await api("/api/estado")).beneficio.atual.problema, /venceu em/);
  assert.equal(gov.recebidos.length, n);
});

test("3.6: declaração revogada em outra aba enquanto a nota espera a vez de reservar o número: a nota não sai", async () => {
  await salvar(NORMAL); assert.ok((await declararReducao(api, ativa)).ok);
  const espera = segurada(), primeira = emitir({ descricao: "PRIMEIRA" }), soltar = await espera, n = gov.recebidos.length;
  const v = await ver({ descricao: "SEGUNDA" }), segunda = cru({ dados: { ...DADOS, descricao: "SEGUNDA" }, previa: v.chave, confirmarServico: true, requisitosNota: REQS });
  await new Promise((ok) => setTimeout(ok, 700));
  assert.ok((await api("/api/empresa/beneficio", { empresa: ativa, cClassTrib: "200052", remover: true })).ok);
  soltar(); await primeira;
  const r = await segunda; assert.equal(r.ok, false); assert.match(r.erro, /^Nenhuma nota foi enviada\./); assert.equal(gov.recebidos.length, n);
});

test("3.6: reenvio confirmado depois do E0314 confere a declaração de novo: revogada, não sai", async () => {
  await salvar({ ...NORMAL, cTribMun: "001", regIbsCbs: "" }); assert.ok((await declararReducao(api, ativa)).ok);
  const r = await emitir({}, { tpAmb: 1, confirmarProducao: true }); assert.ok(r.confirmacao, r.erro || r.motivo);
  const n = gov.recebidos.length; assert.ok((await api("/api/empresa/beneficio", { empresa: ativa, cClassTrib: "200052", remover: true })).ok);
  const c = await api("/api/nfse/confirmacao", { acao: "usar", id: r.confirmacao.id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(c.ok, false); assert.match(c.erro, /Nenhuma nota foi enviada\..*não há declaração/); assert.equal(gov.recebidos.length, n);
});

// ---------- exceção de NBS ----------
test("Exceção de NBS: justificada pelo contador, confirmada em cada nota, com o alerta e o registro na nota e no histórico", async () => {
  await salvar({ ...PURO, cNBS: FORA }); const n = gov.recebidos.length;
  assert.match((await emitir()).erro, /não combina com o serviço 171901/);
  assert.match((await excecao({ justificativa: "porque sim" })).erro, /Escreva a justificativa/); assert.match((await excecao({ confirmar: false })).erro, /marque a confirmação/);
  assert.match((await excecao({ empresa: "outra" })).erro, /empresa selecionada mudou/);
  const x = await excecao(); assert.ok(x.ok, x.erro); assert.equal(x.excecaoNbs.lista.length, 1); assert.equal(x.excecaoNbs.lista[0].problema, "");
  const r = await emitir(); assert.equal(r.codigo, "confirmar-sem-ibscbs"); assert.deepEqual(r.pendencias, ["excecao-nbs"]); assert.match(r.erro, /exceção justificada por Contador de Teste/);
  assert.equal((await emitir({ descricao: "OUTRA NOTA" }, { confirmarSemIbsCbs: r.confirmacao })).ok, false, "a confirmação de uma nota não serve para outra");
  assert.equal(gov.recebidos.length, n);
  const ok = await emitir({}, { confirmarSemIbsCbs: r.confirmacao }); assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.match(gov.recebidos.at(-1).xml, new RegExp(`<cNBS>${FORA}</cNBS>`));
  const e = nota(ok.chave).excecaoNbs; for (const k of ["responsavel", "registro", "em", "nbs", "cTribNac", "divergencia", "justificativa", "por", "confirmadoPor", "confirmadoEm"]) assert.ok(e[k], k);
  assert.match(nota(ok.chave).avisosIbsCbs.join(" "), /não combina/);
  // salvar a Configuração não cria, muda nem apaga exceção
  await salvar({ ...PURO, cNBS: FORA, excecoesNbs: [{ ...e, nbs: "109058000", par: "171901-109058000" }], excecoesNbsMarca: null });
  const est = (await api("/api/estado")).excecaoNbs; assert.deepEqual([est.erro, est.lista.map((d) => d.nbs)], ["", [FORA]]);
});

test("Exceção de NBS não contorna 020202, classificação, redução sem declaração nem direito; revogada, volta a bloquear", async () => {
  const n = gov.recebidos.length, barra = async (emp, msg, dados) => { await salvar({ ...PURO, cNBS: FORA, ...emp }); for (const tpAmb of [1, 2]) { const r = await emitir(dados, { tpAmb, confirmarProducao: true }); assert.equal(r.ok, false); assert.notEqual(r.codigo, "confirmar-sem-ibscbs", String(msg)); assert.match(r.erro, msg); } };
  await salvar({ ...PURO, cNBS: FORA }); await excecao({ revogar: true }); assert.ok((await excecao()).ok);
  await barra({ cIndOp: "020202" }, /020202/); await barra({ cClassTrib: "200028" }, /Exceção de NBS não muda isso/); await barra({ crt: 3 }, /não há declaração/);
  await barra({ cNBS: "109058000" }, /não combina/);
  await salvar({ ...PURO, cNBS: FORA }); const r = await emitir(); assert.equal(r.codigo, "confirmar-sem-ibscbs");
  const x = await excecao({ revogar: true }); assert.equal(x.excecaoNbs.lista.length, 0); assert.ok(x.excecaoNbs.historico.some((l) => l.declaracao?.justificativa === EXC.justificativa));
  assert.match((await emitir({}, { confirmarSemIbsCbs: r.confirmacao })).erro, /não combina/); assert.equal(gov.recebidos.length, n);
});

test("Exceção de NBS: recusa do governo encerra a exceção, que não pode ser refeita nem revogada para recomeçar; outra recusa não encerra", async () => {
  await salvar({ ...PURO, cNBS: FORA }); assert.ok((await excecao()).ok);
  const confirmada = async () => { const r = await emitir(); return emitir({}, { confirmarSemIbsCbs: r.confirmacao }); };
  gov.recusas = ["E0999"]; assert.equal((await confirmada()).status, "rejeitada"); assert.equal((await api("/api/estado")).excecaoNbs.lista[0].problema, "");
  gov.recusas = ["E0316"]; const r = await confirmada(); assert.equal(r.status, "rejeitada", r.erro); assert.match(r.motivo, /exceção de NBS do contador foi encerrada/);
  const n = gov.recebidos.length; assert.match((await emitir()).erro, /já recusou uma nota com o NBS/);
  assert.match((await excecao()).erro, /já recusou/); assert.ok((await excecao({ revogar: true })).ok); assert.match((await excecao()).erro, /já recusou/);
  // nem estragando o arquivo do histórico, que recomeçaria do zero
  const arq = path.join(pasta(), "excecoes-nbs.jsonl"), certo = fs.readFileSync(arq, "utf8"); fs.appendFileSync(arq, "{}\n");
  assert.match((await api("/api/estado")).excecaoNbs.erro, /alterado fora/); assert.match((await excecao()).erro, /já recusou.*E0316/); fs.writeFileSync(arq, certo);
  assert.deepEqual((await api("/api/estado")).excecaoNbs.historico.slice(-3).map((l) => l.acao), ["declarar", "recusar", "retirar"]); assert.equal(gov.recebidos.length, n);
});

// ---------- 4.1 e 4.4 ----------
test("4.1 e 4.4: nota antiga com a DPS recusada no disco: a cópia usa a NFS-e autorizada e a validação diz que a DPS não é a dela", async () => {
  await salvar(PURO); const r = await emitir({ valor: 2345 }); assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const conferir = async () => (await api("/api/validar", { empresa: ativa, chave: r.chave, pdf: false })).notas[0].itens.find((i) => /DPS guardada/.test(i.conferencia));
  assert.notEqual((await conferir())?.ok, false);
  const d = dirNota(nota(r.chave)), certa = fs.readFileSync(path.join(d, "dps-autorizada.xml"), "utf8");
  for (const f of fs.readdirSync(d)) if (/^dps/.test(f)) fs.rmSync(path.join(d, f));
  fs.writeFileSync(path.join(d, "dps.xml"), certa.replace(/<vServ>[^<]+/, "<vServ>1.00").replace(/<SignatureValue>.{8}/, "<SignatureValue>AAAAAAAA"));
  const nfse = fs.readFileSync(path.join(d, "nfse.xml"), "utf8");
  mudarNota(r.chave, (n) => { delete n.dados; n.tentativas = []; });
  const lote = Object.values(await api("/api/lote/origem?mes=2026-12")).flat().find((x) => x?.chave === r.chave); assert.equal(Number(lote.dados.valor), 2345);
  assert.equal((await conferir()).ok, false); assert.equal(fs.readFileSync(path.join(d, "nfse.xml"), "utf8"), nfse);
});

// ---------- tela ----------
const preencherTomador = async (pg) => { await abrirSecao(pg, 2); const t = DADOS.toma; for (const [id, v] of Object.entries({ "s-doc": t.doc, "s-nome": t.nome, "s-cep": t.cep, "s-log": t.logradouro, "s-num": t.numero, "s-bairro": t.bairro, "s-cmun": t.cMun })) await pg.fill("#" + id, v); };
test("Tela: requisitos por nota, declaração vencida, limite de 12 meses e exceção de NBS, sem erro na página", { skip: !chromium && "Playwright não instalado" }, async () => {
  await salvar({ ...PURO, cNBS: "109058000" });
  const pg = await nav.newPage({ viewport: { width: 1300, height: 1000 } }), erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${P.URLBASE}/?t=${P.TOKEN}`); await pg.click('nav.menu button[data-p="p-cfg"]');
  await pg.locator("[data-nova-excecao] summary").click();
  assert.equal(await pg.inputValue("#exc-nbs"), "109058000");                        // vem da divergência da Configuração; o resto a pessoa escreve
  assert.equal(await pg.isChecked("#exc-ok"), false); assert.equal(await pg.inputValue("#exc-just"), "");
  await pg.click("#exc-salvar"); await pg.waitForFunction(() => /justificativa/.test(document.querySelector("#exc-msg").textContent));
  await pg.fill("#exc-just", EXC.justificativa); await pg.fill("#exc-resp", EXC.responsavel); await pg.fill("#exc-crc", EXC.registro);
  await pg.click("#exc-salvar"); await pg.waitForFunction(() => /marque a confirmação/.test(document.querySelector("#exc-msg").textContent));
  await pg.check("#exc-ok"); await pg.click("#exc-salvar");
  await pg.locator('[data-excecao="171901-109058000"]').waitFor(); assert.match(await pg.locator("[data-historico-excecao]").textContent(), /Contador de Teste/);
  if (process.env.EMITEJA_PRINTS) await pg.locator("#e-exc").screenshot({ path: path.join(process.env.EMITEJA_PRINTS, "excecao.png") });
  await pg.click('[data-excecao="171901-109058000"] [data-revogar-excecao]'); await pg.locator("[data-excecao]").first().waitFor({ state: "detached" });
  assert.match(await pg.locator("[data-historico-excecao]").textContent(), /exceção revogada/);
  // declaração vencida: aviso na Configuração, e a nova só vai até 12 meses
  await salvar(NORMAL); declararHa13Meses(); await pg.reload(); await pg.click('nav.menu button[data-p="p-cfg"]');
  await pg.locator("[data-declaracao]", { hasText: /venceu em .* não fundamenta novas reduções/ }).waitFor(); assert.match(await pg.locator("#ben-declaradas").textContent(), /VENCIDA/);
  assert.equal(await pg.getAttribute("#ben-ate", "max"), emMeses(12));
  // com declaração em vigor, cada requisito da nota é uma caixa, e o botão só libera com todas
  assert.ok((await declararReducao(api, ativa)).ok); await pg.reload(); await pg.click('nav.menu button[data-p="p-nfse"]');
  await pg.fill("#s-comp-data", DADOS.competencia); await pg.fill("#s-valor", "1.000,00"); await pg.fill("#s-desc", DADOS.descricao); await preencherTomador(pg);
  await pg.click("#s-go"); const q = pg.locator("#s-confirm"), botao = q.locator("button.primary"), caixas = q.locator("[data-requisito-nota]");
  await caixas.first().waitFor(); assert.equal(await caixas.count(), 2); assert.equal(await q.locator("[data-requisito-nota]:checked").count(), 0);
  await q.locator("[data-servico]").check(); assert.equal(await botao.isDisabled(), true);
  await caixas.nth(0).check(); assert.equal(await botao.isDisabled(), true); await caixas.nth(1).check(); assert.equal(await botao.isDisabled(), false);
  if (process.env.EMITEJA_PRINTS) await q.screenshot({ path: path.join(process.env.EMITEJA_PRINTS, "requisitos.png") });
  const n = gov.recebidos.length; await botao.click(); await pg.locator("#s-result .result").filter({ hasText: /autorizada/i }).waitFor(); assert.equal(gov.recebidos.length, n + 1);
  assert.deepEqual(erros, []); await pg.close();
});
