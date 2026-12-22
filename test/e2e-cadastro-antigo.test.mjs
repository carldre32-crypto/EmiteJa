// Empresa cadastrada por versão antiga (valores que o programa preenchia sozinho): nada se perde, a emissão pede confirmação e a
// numeração continua. Também: cadastro incompleto só para a nota que usa o campo, e histórico de benefício à prova de mudança.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CNPJ, chromium, gov, emissorFalso, pfxDeTeste, abrirPrograma, declararReducao } from "./e2e-comum.mjs";

const PRINTS = process.env.EMITEJA_PRINTS, sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const sha256 = (t) => crypto.createHash("sha256").update(t).digest("hex");
const TOMA = { doc: "11222333000181", nome: "CLIENTE ANTIGO", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cMun: "1501402" };
const DADOS = { descricao: "SERVICOS CONTABEIS", valor: 1500, retencao: 1, competencia: "2026-12-01", cTribNac: "171901", cNBS: "113022100", toma: TOMA };
const ID = "DPS150140221134389900016100001000000000000021", XML = `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse"><infDPS Id="${ID}"><tpAmb>2</tpAmb></infDPS></DPS>`;
const NFSE = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS1"><nNFSe>21</nNFSe><cStat>100</cStat>${XML}</infNFSe></NFSe>`;
// Igual ao que a versão anterior gravava: padrões de fábrica misturados com o que foi digitado, sem "confirmados".
const ANTIGA = { uf: "PA", municipio: "Belem", cMun: "1501402", crt: 1, csosn: "102", cstIcms: "00", cstPis: "07", cstCofins: "07", cfop: "5102", natOp: "Venda de mercadoria", razao: "EMPRESA ANTIGA LTDA", cnpj: CNPJ,
  logradouro: "AVENIDA A", numero: "10", bairro: "MARCO", cep: "66093675", fone: "9132428603", email: "a@b.com.br", cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", regIbsCbs: "1", regIbsCbsDesde: "", pTotTribSN: "", im: "", emiteTodoMes: true };
let srv, prog, BASE, PASTA, URLBASE, TOKEN, api, nav, antes;
const cfg = () => JSON.parse(fs.readFileSync(path.join(PASTA, "config.json"), "utf8"));
const ver = (dados = DADOS) => api("/api/nfse/visualizar", { empresa: CNPJ, tpAmb: 2, dados });
const salvar = (empresa) => api("/api/empresa", { empresa });
const arquivos = () => { const m = {}; for (const f of fs.readdirSync(PASTA, { recursive: true })) if (f !== "config.json" && fs.statSync(path.join(PASTA, f)).isFile()) m[f] = sha(path.join(PASTA, f)); return m; };

before(async () => {
  srv = await emissorFalso();
  BASE = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-antiga-")); PASTA = path.join(BASE, "dados", "empresas", CNPJ);
  const doc = path.join(PASTA, "homologacao", "2026", "2026-12", ID); fs.mkdirSync(doc, { recursive: true });
  const w = (f, x) => fs.writeFileSync(path.join(PASTA, f), typeof x === "string" ? x : JSON.stringify(x, null, 2));
  w("config.json", { empresa: ANTIGA, nfe: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } }, nfse: { serie: { 1: 1, 2: 1 }, proximo: { 1: 57, 2: 22 }, certificado: "proprio" } });
  w("notas.json", [{ chave: ID, tipo: "nfse", tpAmb: 2, serie: 1, numero: 21, nNFSe: "21", status: "autorizada", dhEmi: "2026-12-20T10:00:00-03:00", competencia: "2026-12", cliente: "CLIENTE ANTIGO", total: 1500, dados: DADOS }]);
  w("tomadores.json", [{ ...TOMA }]); w(".organizado-v2", "2026-12-01T00:00:00.000Z");
  fs.writeFileSync(path.join(PASTA, "certificado.pfx"), Buffer.from(pfxDeTeste(), "base64"));
  for (const f of ["dps.xml", "nfse.xml"]) fs.writeFileSync(path.join(doc, f), f === "dps.xml" ? XML : NFSE);
  fs.writeFileSync(path.join(doc, "manifesto.json"), JSON.stringify(Object.fromEntries(["dps.xml", "nfse.xml"].map((f) => [f, { sha256: sha(path.join(doc, f)), gravadoEm: "2026-12-20T13:00:00.000Z" }]))));
  antes = arquivos();
  ({ prog, URLBASE, TOKEN, api } = await abrirPrograma(srv, { base: BASE }));
  nav = chromium && await chromium.launch();
});
after(async () => { await nav?.close(); prog?.kill(); srv?.close(); fs.rmSync(BASE, { recursive: true, force: true }); });

test("Abrir com o programa novo não muda nada: configuração, notas, XML, certificado e numeração iguais", async () => {
  const e = await api("/api/estado");
  assert.deepEqual(arquivos(), antes); assert.deepEqual(cfg().empresa, ANTIGA);
  assert.deepEqual([e.nfse.proximo["1"], e.nfse.proximo["2"]], [57, 22]);
  assert.deepEqual(e.empresa.aConfirmar, ["crt", "regIbsCbs", "cMun", "csosn", "cstIcms", "cstPis", "cstCofins", "cfop", "natOp"]);
});

test("Antes da confirmação a emissão para sem gastar número; o resto do programa funciona", async () => {
  const total = gov.recebidos.length;
  assert.ok((await api("/api/certificado", { senha: "teste" })).ok);                    // o certificado antigo abre
  const v = await ver(); assert.equal(v.ok, false); assert.match(v.erro, /município da empresa.*confirme o valor antigo/);
  const r = await api("/api/nfse/emitir", { empresa: CNPJ, tpAmb: 2, dados: DADOS }); assert.match(r.erro, /Confirme o regime em Configuração/);
  assert.deepEqual([gov.recebidos.length, cfg().nfse.proximo["2"]], [total, 22]);
  // consultar, baixar, DANFSe, tomadores, cópia, planilha e backup não dependem do que falta
  assert.equal(Object.values(await api("/api/notas")).filter((n) => n?.chave === ID).length, 1);
  const baixar = (p) => fetch(`${URLBASE}${p}${p.includes("?") ? "&" : "?"}t=${TOKEN}`);
  assert.equal(await (await baixar(`/xml/${ID}`)).text(), NFSE);
  for (const p of [`/danfe/${ID}`, `/zip/${ID}`]) assert.equal((await baixar(p)).status, 200, p);
  const cp = await api("/api/nfse/copiar", { empresa: CNPJ, grupos: ["descricao", "valor", "iss", "codigos", "tomador"], competencia: "2026-12-10", itens: [{ chave: ID }] });
  assert.equal(cp.itens[0].dados.valor, 1500);
  const destino = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-bkp-"));
  assert.ok((await api("/api/backup/config", { destino, automatico: false })).ok); const b = await api("/api/backup/fazer", {}); assert.ok(b.ok, b.erro);
  assert.equal(sha(path.join(destino, "EmiteJa-backup", "empresas", CNPJ, "certificado.pfx")), antes["certificado.pfx"]);
  fs.rmSync(destino, { recursive: true, force: true });
  // cancelar chega ao governo: o que impede não é o cadastro
  const c = await api("/api/nfe/cancelar", { chave: ID, justificativa: "Cancelamento de teste do cadastro antigo" });
  assert.doesNotMatch(String(c.erro), /Falta (preencher|informar)|Confirme o regime/);
});

test("Tela: valor antigo aparece para confirmar, salvar sem mexer não perde nem confirma, confirmar libera e a numeração continua", { skip: !chromium && "Playwright não instalado" }, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1400 }, deviceScaleFactor: 2 }), erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`); await pg.click('nav.menu button[data-p="p-cfg"]');
  await pg.locator('[data-confirmar="crt"]').waitFor();
  assert.equal(await pg.locator("#e-crt").inputValue(), "");
  assert.match(await pg.locator('[data-confirmar="crt"]').innerText(), /a confirmar: Simples Nacional/); assert.match(await pg.locator('[data-confirmar="cMun"]').innerText(), /1501402 \(Belém\/PA\)/);
  const salvarTela = async () => { await pg.evaluate(() => { document.getElementById("e-msg").textContent = ""; }); await pg.click("#e-save"); await pg.locator("#e-msg", { hasText: "Salvo." }).waitFor(); };
  await salvarTela();
  const c1 = cfg().empresa; for (const [k, v] of Object.entries(ANTIGA)) assert.equal(String(c1[k] ?? ""), String(v), k);
  assert.deepEqual(c1.confirmados, {}); assert.equal((await ver()).ok, false);
  await pg.locator('[data-confirmar="crt"] button').click();
  assert.equal(await pg.locator("#e-crt").inputValue(), "1"); assert.equal(await pg.locator("#e-regIbsCbs").inputValue(), "");
  if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await pg.screenshot({ path: path.join(PRINTS, "confirmar.png"), fullPage: true }); }
  await pg.locator('[data-confirmar="regIbsCbs"] button').click(); await pg.locator('[data-confirmar="cMun"] button').click();
  await pg.fill("#e-pTotTribSN", "0"); await salvarTela();
  const c2 = cfg().empresa; assert.deepEqual(Object.keys(c2.confirmados).sort(), ["cMun", "crt", "regIbsCbs"]); assert.match(c2.confirmados.crt.por, / em /);
  assert.deepEqual(erros, []); await pg.close();
  const v = await ver(); assert.equal(v.situacao, "ok", v.erro || v.mensagens?.join(" "));
  const r = await api("/api/nfse/emitir", { empresa: CNPJ, tpAmb: 2, dados: DADOS });
  assert.equal(r.status, "autorizada", r.erro || r.motivo); assert.equal(Number(r.numero), 22);
  assert.deepEqual([cfg().nfse.proximo["1"], cfg().nfse.proximo["2"]], [57, 23]);
  // tudo o que já existia continua igual (só o índice de notas e os tomadores ganharam registros)
  const agora = arquivos(); for (const [f, h] of Object.entries(antes)) if (!/^(notas|tomadores)\.json$|manifesto\.json$/.test(f)) assert.equal(agora[f], h, f);
  // o manifesto só ganha o PDF gerado: os XMLs seguem com o mesmo SHA-256
  const man = JSON.parse(fs.readFileSync(path.join(PASTA, "homologacao", "2026", "2026-12", ID, "manifesto.json"), "utf8")); assert.equal(man["dps.xml"].sha256, sha256(XML)); assert.equal(man["nfse.xml"].sha256, sha256(NFSE));
  const velha = JSON.parse(fs.readFileSync(path.join(PASTA, "notas.json"), "utf8")).find((n) => n.chave === ID); assert.deepEqual([velha.numero, velha.status, velha.total], [21, "autorizada", 1500]);
});

test("Cadastro incompleto: o que falta à NF-e não para a NFS-e, e o que falta à NFS-e não para a NF-e", async () => {
  await salvar({ ...ANTIGA, pTotTribSN: "0" });
  await salvar({ csosn: "", cfop: "" });
  let e = await api("/api/estado"); assert.match(e.avisosNfe.join(" "), /inscrição estadual.*CFOP.*CSOSN/); assert.ok(!e.avisosConfig.some((a) => /CSOSN|CFOP|estadual/.test(a.texto)));
  assert.equal((await ver()).situacao, "ok");
  const NFE = { dest: { doc: "11222333000181", nome: "X", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belém", uf: "PA", cMun: "1501402" }, itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", origem: "0", qtd: 1, vu: 10 }], pagamento: "17", frete: 9, presenca: 1, consumidorFinal: 1 };
  const verNfe = () => api("/api/nfe/visualizar", { empresa: CNPJ, tpAmb: 1, dados: NFE });
  assert.match((await verNfe()).erro, /CSOSN, em Configuração/);
  await salvar({ ie: "151234567", csosn: "102", cfop: "5102", pTotTribSN: "", cTribNac: "" });
  e = await api("/api/estado"); assert.deepEqual(e.avisosNfe, []); assert.ok(e.avisosConfig.some((a) => a.campo === "pTotTribSN" && a.nivel === "bloqueio"));
  assert.equal((await verNfe()).situacao, "ok"); assert.match((await ver()).erro, /% total de tributos/);
  assert.match((await salvar({ cMun: "9999999" })).erro, /não existe na tabela oficial/);
  await salvar({ ...ANTIGA, pTotTribSN: "0" });
});

test("Empresa nova: nasce sem regime, município nem tributação; salva incompleta e avisa", async () => {
  await api("/api/empresas/nova", {});
  let e = await api("/api/estado"); for (const k of ["crt", "regIbsCbs", "cMun", "uf", "csosn", "cstPis", "cfop", "natOp"]) assert.equal(e.empresa[k], undefined, k);
  e = await salvar({ cnpj: "11222333000181", razao: "EMPRESA NOVA", crt: "" }); assert.ok(e.ok, e.erro);
  assert.ok(e.avisosConfig.some((a) => a.campo === "crt" && /não presume o regime/.test(a.texto))); assert.match(e.avisosNfe[0], /\(CRT\)/);
  const v = await api("/api/nfse/visualizar", { empresa: e.ativa, tpAmb: 2, dados: DADOS }); assert.equal(v.ok, false);
  e = await salvar({ cnpj: "11222333000181", crt: 1, cMun: "1501402" });
  assert.ok(e.avisosConfig.some((a) => /não presume o Simples puro/.test(a.texto))); assert.deepEqual([e.empresa.municipio, e.empresa.uf], ["Belém", "PA"]);
  assert.ok((await api("/api/empresas/usar", { id: CNPJ })).ok);
});

test("Histórico das declarações: só acrescenta; linha mudada, retirada ou arquivo apagado derruba o direito sem parar o resto", async () => {
  await salvar({ ...ANTIGA, crt: 3, pTotTribSN: "0", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0" });
  const f = path.join(PASTA, "declaracoes-beneficio.jsonl"), linhas = () => fs.readFileSync(f, "utf8").trim().split("\n");
  assert.ok((await declararReducao(api, CNPJ)).ok); const l1 = linhas()[0];
  assert.ok((await declararReducao(api, CNPJ, { responsavel: "Outra Contadora" })).ok); assert.equal(linhas()[0], l1); assert.equal(linhas().length, 2);
  const [a, b] = linhas().map((x) => JSON.parse(x)); assert.equal(b.anterior, a.hash); assert.deepEqual([a.declaracao.responsavel, a.declaracao.registro, a.declaracao.requisitos.length], ["Contador de Teste", "CRC-PA 012345/O-7", 5]);
  assert.equal(cfg().empresa.beneficios, undefined); assert.equal((await ver()).situacao, "ok");
  const bom = fs.readFileSync(f, "utf8");
  for (const [nome, ruim] of [["mudada", bom.replace("Contador de Teste", "Contador Trocado")], ["última retirada", l1 + "\n"], ["primeira retirada", linhas()[1] + "\n"], ["apagado", null]]) {
    if (ruim === null) fs.rmSync(f); else fs.writeFileSync(f, ruim);
    const v = await ver(); assert.equal(v.situacao, "bloquear", nome); assert.match(v.mensagens.join(" "), /alterado fora do EmiteJá/, nome);
    const e = await api("/api/estado"); assert.ok(e.ok && e.beneficio.erro, nome); assert.equal(e.beneficio.atual, null);
    fs.writeFileSync(f, bom);
  }
  // só quem usa a redução é afetado; declarar de novo guarda o arquivo recusado e recomeça citando o hash dele
  const ruim = bom.replace("Contador de Teste", "Contador Trocado"); fs.writeFileSync(f, ruim);
  await salvar({ crt: 1 }); assert.equal((await ver()).situacao, "ok"); await salvar({ crt: 3 });
  assert.ok((await declararReducao(api, CNPJ)).ok); assert.equal((await ver()).situacao, "ok");
  const novo = JSON.parse(linhas()[0]); assert.equal(novo.n, 1); assert.equal(sha(path.join(PASTA, novo.substitui.arquivo)), novo.substitui.sha256); assert.equal(fs.readFileSync(path.join(PASTA, novo.substitui.arquivo), "utf8"), ruim);
});
