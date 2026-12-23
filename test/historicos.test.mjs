// Correções da auditoria do PR 27 (23/12/2026): históricos que só acrescentam (declarações de redução e exceções de NBS), validade de 12
// meses, revogação, requisitos por nota, classificação pelo par serviço x NBS e exceção do contador. Funções puras e pasta temporária, sem rede.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), require = createRequire(import.meta.url);
let R, OUT;
before(async () => {
  OUT = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-hist-")), "r.cjs");
  await build({ stdin: { contents: 'export * from "./src/store.js"; export * from "./src/beneficio.js"; export * from "./src/excecao-nbs.js"; export * from "./src/nbs-correlacao.js"; export * from "./src/ibscbs-regra.js"; export { conferirNfse } from "./src/ibscbs.js"; export { regimeDaEmpresa } from "./src/regime.js"; export { fazer } from "./src/backup.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: OUT, logLevel: "error" });
  R = require(OUT);
});
const json = (f) => JSON.parse(fs.readFileSync(path.join(RAIZ, "src", f), "utf8"));
const dia = (n) => new Date(Date.now() - 3 * 3600e3 + n * 864e5).toISOString().slice(0, 10), ha = (n) => new Date(Date.now() - n * 864e5);
const REQ = { profissaoListada: true, sociosHabilitados: true, semSocioPj: true, naoSociaDePj: true, semOutraAtividade: true, prestadoPelosSocios: true };
const declarar = (mais = {}, em) => R.montarDeclaracao({ cClassTrib: "200052", requisitos: REQ, responsavel: "Contador Xavier", registro: "CRC-PA 012345/O-7", inicio: "2026-01-01", fim: dia(300), ...mais }, "u em pc", em);
const EXC = { cTribNac: "171901", nbs: "113021100", justificativa: "Consultoria contábil prestada junto com a escrituração do cliente", responsavel: "Contador Xavier", registro: "CRC-PA 012345/O-7", confirmar: true };
const excecao = (mais = {}, historico) => R.montarExcecao({ ...EXC, ...mais }, "u em pc", historico);
const EMP = { cnpj: "11343899000161", crt: 3, cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", cMun: "1501402" }, PURO = { ...EMP, crt: 1, regIbsCbs: "1" };
const TOMA = { doc: "44641193000135", nome: "TOMADOR", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cMun: "1501402" };
const nota = (mais = {}) => ({ competencia: "2026-12-01", valor: 1000, descricao: "SERVICO", retencao: 1, toma: TOMA, ...mais });
const direito = (d, comp = "2026-12-01", hoje) => R.direitoReducao({ ...EMP, beneficios: [d] }, "200052", comp, R.regimeDaEmpresa(EMP, comp), hoje);
const nova = () => { const s = R.criarStore(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-hist-"))), p = s.atual.pasta;
  return { s, arq: path.join(p, "declaracoes-beneficio.jsonl"), cfg: path.join(p, "config.json"), dec: (c = "200052", v = declarar()) => s.registrarHistorico("beneficio", c, () => v, "u"), emp: () => s.config().empresa }; };
const linhas = (f) => fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const encadear = (l) => ({ ...l, hash: crypto.createHash("sha256").update(JSON.stringify(l)).digest("hex") });

// ---------- 3.5: histórico ----------
test("Histórico: linha acrescentada por fora (mesmo com o hash certo), retirada, mudada ou sem marca derruba tudo", () => {
  const casos = {
    acrescentada: (h) => { const u = linhas(h.arq).at(-1); fs.appendFileSync(h.arq, JSON.stringify(encadear({ n: u.n + 1, anterior: u.hash, acao: "declarar", cClassTrib: "200029", por: "x", em: new Date().toISOString(), declaracao: { ...declarar(), cClassTrib: "200029" } })) + "\n"); },
    "última retirada": (h) => fs.writeFileSync(h.arq, linhas(h.arq).slice(0, -1).map((l) => JSON.stringify(l) + "\n").join("")),
    mudada: (h) => fs.writeFileSync(h.arq, fs.readFileSync(h.arq, "utf8").replace("Contador Xavier", "Outro Contador")),
    "sem marca na Configuração": (h) => { const c = JSON.parse(fs.readFileSync(h.cfg, "utf8")); delete c.empresa.beneficiosMarca; fs.writeFileSync(h.cfg, JSON.stringify(c)); },
    apagado: (h) => fs.rmSync(h.arq),
  };
  for (const [nome, mexer] of Object.entries(casos)) {
    const h = nova(); h.dec(); h.dec("200028");
    assert.equal(h.emp().beneficios.length, 2, nome); assert.equal(h.emp().beneficiosErro, "", nome);
    mexer(h);
    const antes = fs.existsSync(h.arq) && fs.readFileSync(h.arq, "utf8"), e = h.emp();
    assert.deepEqual(e.beneficios, [], nome); assert.match(e.beneficiosErro, /alterado fora do EmiteJá ou está incompleto/, nome);
    assert.match(R.direitoReducao({ ...EMP, ...e }, "200052", "2026-12-01", R.regimeDaEmpresa(EMP, "2026-12")).motivo, /alterado fora do EmiteJá/, nome);
    // a declaração nova recomeça o histórico e o arquivo recusado fica guardado, igual
    h.dec(); assert.equal(h.emp().beneficios.length, 1, nome);
    const guardado = fs.readdirSync(h.s.atual.pasta).filter((f) => /recusado/.test(f));
    if (antes) assert.equal(fs.readFileSync(path.join(h.s.atual.pasta, guardado[0]), "utf8"), antes, nome);
  }
});

test("Histórico: queda do programa no meio da gravação não vira adulteração nem perde a declaração anterior", () => {
  // caiu antes de a linha entrar no arquivo: vale o que havia antes
  const h = nova(); h.dec();
  const cfg1 = fs.readFileSync(h.cfg, "utf8"), arq1 = fs.readFileSync(h.arq, "utf8");
  h.dec("200028"); const arq2 = fs.readFileSync(h.arq, "utf8"), m = JSON.parse(cfg1);
  m.empresa.beneficiosMarca.pendente = { n: 2, hash: linhas(h.arq)[1].hash }; // o que a 1ª das três gravações deixa
  fs.writeFileSync(h.cfg, JSON.stringify(m)); fs.writeFileSync(h.arq, arq1);
  assert.equal(h.emp().beneficiosErro, ""); assert.deepEqual(h.emp().beneficios.map((d) => d.cClassTrib), ["200052"]);
  // caiu depois de a linha entrar: ela vale, e o histórico continua dali
  fs.writeFileSync(h.arq, arq2);
  assert.equal(h.emp().beneficiosErro, ""); assert.equal(h.emp().beneficios.length, 2);
  h.dec("200029"); assert.equal(h.emp().beneficiosErro, ""); assert.deepEqual(linhas(h.arq).map((l) => l.n), [1, 2, 3]);
  // o anúncio não abre porta para uma linha diferente da anunciada
  fs.writeFileSync(h.cfg, JSON.stringify(m)); fs.writeFileSync(h.arq, arq1 + JSON.stringify(encadear({ n: 2, anterior: linhas(h.arq)[0].hash, acao: "declarar", cClassTrib: "200034", por: "x", em: "", declaracao: declarar() })) + "\n");
  assert.match(h.emp().beneficiosErro, /alterado fora/);
});

test("Histórico: dois programas gravando ao mesmo tempo não perdem linha, e quem lê no meio não vê adulteração falsa", async () => {
  const h = nova(), base = path.dirname(h.s.DADOS); h.dec();
  const filho = (quem, corpo) => new Promise((ok, falha) => { const p = spawn(process.execPath, ["-e", `const R=require(${JSON.stringify(OUT)});const s=R.criarStore(${JSON.stringify(base)});${corpo}`], { stdio: ["ignore", "pipe", "inherit"] }); let t = ""; p.stdout.on("data", (d) => (t += d)); p.on("exit", (c) => (c ? falha(new Error(quem)) : ok(t))); });
  const grava = (q) => filho(q, `for(let i=0;i<15;i++)s.registrarHistorico("beneficio","2000"+(28+i%2),()=>(${JSON.stringify(declarar())}),"${q}");`);
  const [, , lidas] = await Promise.all([grava("a"), grava("b"), filho("c", 'let e=0;const ate=Date.now()+900;while(Date.now()<ate)if(s.config().empresa.beneficiosErro)e++;console.log(e);')]);
  assert.equal(Number(lidas), 0); assert.equal(h.emp().beneficiosErro, ""); assert.equal(linhas(h.arq).length, 31);
});

test("Backup leva os dois históricos e guarda a versão anterior quando mudam", async () => {
  const h = nova(), destino = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-hist-"));
  h.dec(); h.s.registrarHistorico("excecaoNbs", "171901-113021100", () => excecao(), "u");
  await R.fazer(h.s.DADOS, destino); h.s.registrarHistorico("excecaoNbs", "171901-113021100", () => null, "u"); await R.fazer(h.s.DADOS, destino);
  const dir = path.join(destino, "EmiteJa-backup", "empresas", h.s.ativa), nomes = fs.readdirSync(dir);
  assert.equal(linhas(path.join(dir, "excecoes-nbs.jsonl")).length, 2); assert.ok(nomes.some((n) => n.startsWith("excecoes-nbs.jsonl.anterior-"))); assert.ok(nomes.includes("declaracoes-beneficio.jsonl"));
});

// ---------- 3.6: validade, revogação e requisitos ----------
test("Declaração: no máximo 12 meses a partir da emissão; registra emissão, início e vencimento; não nasce vencida", () => {
  const em = new Date("2026-12-23T15:00:00Z"), com = (fim, inicio = "2026-12-01") => declarar({ inicio, fim }, em);
  const d = com("2027-12-23"); assert.deepEqual([d.em, d.inicio, d.fim, R.vencimentoDe(d)], [em.toISOString(), "2026-12-01", "2027-12-23", "2027-12-23"]);
  assert.throws(() => com("2027-12-24"), /no máximo 12 meses a partir da emissão: o vencimento pode ser até 23\/12\/2027/);
  assert.throws(() => com("2028-01-31", "2028-01-01"), /12 meses a partir da emissão/); // conta da emissão, não do início
  assert.throws(() => com("2026-12-22"), /já passou/); assert.throws(() => com("2026-11-30"), /antes do início/); assert.throws(() => com(""), /início e o fim/);
  // a emissão conta pelo dia de Belém, e 29/02 vai para 01/03
  assert.equal(R.limiteDaDeclaracao(new Date("2026-12-24T01:00:00Z")), "2027-12-23"); assert.equal(R.limiteDaDeclaracao(new Date("2028-02-29T15:00:00Z")), "2029-03-01");
});

test("Declaração vencida não fundamenta nota nova, nem de competência dentro do período; nada é renovado sozinho", () => {
  const d = declarar({ fim: dia(-10) }, ha(100));
  assert.equal(direito(d, "2026-12-01", dia(-10)).ok, true);                    // último dia
  const r = direito(d); assert.equal(r.ok, false); assert.match(r.motivo, /venceu em .* e não fundamenta novas reduções.*não é renovada sozinha/);
  assert.equal(R.decidirIbsCbs({ ...EMP, beneficios: [d] }, nota(), 2).situacao, "bloquear");
  assert.equal(R.decidirIbsCbs({ ...PURO, beneficios: [d] }, nota(), 1).situacao, "ok"); // no DAS não há redução a fundamentar
  // antiga, gravada com prazo de anos: vale só até 12 meses da emissão, e o arquivo não é alterado
  const h = nova(), longa = { ...declarar({ fim: dia(3) }, ha(360)), fim: "2031-12-31" }; h.dec("200052", longa);
  const antes = fs.readFileSync(h.arq, "utf8"), lida = h.emp().beneficios[0];
  assert.equal(direito(lida).ok, true); assert.ok(R.vencimentoDe(lida) <= dia(6)); assert.match(direito(lida, "2026-12-01", dia(7)).motivo, /venceu em/);
  assert.equal(fs.readFileSync(h.arq, "utf8"), antes); assert.equal(lida.fim, "2031-12-31");
  assert.match(direito({ ...declarar(), em: undefined }).motivo, /não tem data de emissão/);
});

test("Declaração antiga sem um requisito que a lei exige não vale; a alternativa do § 3º continua valendo", () => {
  const d = declarar(); d.requisitos = d.requisitos.filter((r) => r.id !== "profissaoListada");
  assert.match(direito(d).motivo, /não confirma tudo o que a lei exige.*Falta: O serviço é de uma das 18 profissões/);
  assert.equal(direito({ ...d, requisitos: undefined }).ok, false);
  assert.equal(direito(declarar({ requisitos: { educacaoFisica: true } })).ok, true);
});

test("Revogação antecipada: para de valer na hora, a declaração continua no histórico e só uma nova volta a liberar", () => {
  const h = nova(); h.dec(); const chave = (e) => R.chaveConfirmacao({ ...EMP, beneficios: e.beneficios }, nota(), 2), k1 = chave(h.emp());
  h.dec("200052", null);
  assert.deepEqual(h.emp().beneficios, []); assert.notEqual(chave(h.emp()), k1);  // a nota que estava sendo preparada cai
  assert.deepEqual(linhas(h.arq).map((l) => [l.acao, l.declaracao?.responsavel]), [["declarar", "Contador Xavier"], ["retirar", undefined]]);
  assert.throws(() => h.dec("200052", null), /Não há declaração para retirar/);
  h.dec(); assert.equal(h.emp().beneficios.length, 1); assert.equal(h.s.historico("beneficio").length, 3);
});

// ---------- 3.4: requisitos por nota ----------
test("Requisitos que dependem do cliente, do produto ou da operação são pedidos em cada nota; os da empresa, só na declaração", () => {
  assert.deepEqual(R.requisitosDaNota(declarar()).map((r) => r.id), ["profissaoListada", "prestadoPelosSocios"]);
  assert.deepEqual(R.requisitosDaNota(declarar({ requisitos: { educacaoFisica: true } })).map((r) => r.id), ["educacaoFisica"]);
  for (const c of R.comReducao()) {
    const q = R.requisitosDe(c); if (q.naoMapeado) continue;
    const porNota = R.requisitosDaNota({ cClassTrib: c, requisitos: q.itens }).map((r) => r.id);
    for (const i of q.itens) if (/cliente|comprador|destinat|NCM|NBS da nota|^O (serviço|produto|bem|medicamento|dispositivo)|^A operação|^É /i.test(i.texto)) assert.ok(porNota.includes(i.id), `${c}: ${i.id}`);
  }
  for (const [c, id] of [["200040", "clientePublico"], ["200043", "clientePublico"], ["200016", "clientePermitido"], ["410027", "clienteExterior"], ["515001", "clienteDoDiferimento"], ["200029", "servicoAnexoIII"]])
    assert.ok(R.requisitosDaNota({ cClassTrib: c, requisitos: R.requisitosDe(c).itens }).some((r) => r.id === id), c);
});

// ---------- 3.3: par serviço x NBS ----------
test("Classificação pelo par serviço x NBS: nenhum dos pares do Anexo VIII aceita o que o anexo só dá ao mesmo NBS em outro item", () => {
  const a8 = json("anexo-viii.json"), codigos = Object.keys(json("anexo-b.json").codigos); let pares = 0, diferentes = 0, conferidos = 0;
  for (const [item, nbs] of Object.entries(a8.itens)) for (const [n, par] of Object.entries(nbs)) {
    pares++;
    const serv = item.length === 6 ? item : codigos.find((c) => c.startsWith(item)); if (!serv) continue;
    conferidos++;
    const c = R.classTribDoNbs(n, serv); assert.deepEqual([c.lista, c.indop], [par.cClassTrib, par.indop], `${item} ${n}`);
    const fora = a8.nbs[n].cClassTrib.filter((x) => !par.cClassTrib.includes(x)); if (fora.length) diferentes++;
    for (const x of fora) assert.ok(R.problemasDoGrupo({ cst: json("lc214-dados.json").classTrib[x].cst, cClassTrib: x, cIndOp: "100301" }, { cNBS: n, cTribNac: serv, competencia: "2026-12", tpAmb: 2, regime: { ibsFora: false } }).some((t) => t.includes(`só admite cClassTrib ${par.cClassTrib.join(", ")}`)), `${item} ${n} ${x}`);
  }
  assert.equal(pares, 997); assert.equal(diferentes, 135); assert.ok(conferidos > 990, conferidos);
  // os casos da auditoria: o 17.01 não tem a redução que o mesmo NBS tem no 17.14; o serviço contábil não muda
  const s = (cTribNac, cNBS, cst, cClassTrib) => R.decidirIbsCbs({ ...PURO, cTribNac, cNBS, cstIbsCbs: cst, cClassTrib }, nota(), 1).situacao;
  assert.deepEqual([s("170101", "113031000", "200", "200052"), s("170101", "113031000", "000", "000001"), s("171401", "113031000", "200", "200052"), s("171401", "113031000", "000", "000001"), s("171901", "113022100", "200", "200052")], ["bloquear", "ok", "ok", "bloquear", "ok"]);
});

// ---------- exceção de NBS ----------
test("Exceção de NBS: exige justificativa, contador com CRC e confirmação; registra a divergência; só onde ela existe", () => {
  const e = excecao(); assert.match(e.divergencia, /O NBS 113021100 não combina com o serviço 171901/);
  assert.deepEqual([e.par, e.nbs, e.cTribNac, e.responsavel, e.registro, e.por], ["171901-113021100", "113021100", "171901", "Contador Xavier", "CRC-PA 012345/O-7", "u em pc"]); assert.ok(e.em && e.justificativa && e.anexo);
  for (const [mais, msg] of [[{ justificativa: "" }, /Escreva a justificativa/], [{ justificativa: "x".repeat(60) }, /Escreva a justificativa/], [{ responsavel: "Xavier" }, /nome completo/], [{ registro: "123" }, /CRC/],
    [{ confirmar: undefined }, /marque a confirmação.*não combina/], [{ confirmar: "true" }, /marque a confirmação/], [{ nbs: "888888888" }, /E0316/], [{ nbs: "113022100" }, /não diverge/], [{ nbs: "102020000" }, /não diverge/], [{ cTribNac: "171999" }, /não existe na lista nacional/]])
    assert.throws(() => excecao(mais), msg, JSON.stringify(mais));
});

test("Exceção de NBS: a nota continua com o alerta e só segue com confirmação; revogada ou de outro par, bloqueia", () => {
  const h = nova(), par = "171901-113021100", emp = () => ({ ...PURO, cNBS: "113021100", ...h.emp(), cnpj: PURO.cnpj }), dec = (d = {}, amb = 1, e = emp()) => R.decidirIbsCbs(e, nota(d), amb);
  assert.equal(dec().situacao, "bloquear"); assert.match(dec().mensagens.join(" "), /registrar uma exceção justificada/);
  h.s.registrarHistorico("excecaoNbs", par, () => excecao(), "u");
  for (const amb of [1, 2]) {
    const d = dec({}, amb); assert.equal(d.situacao, "confirmar"); assert.deepEqual(d.pendencias, ["excecao-nbs"]);
    for (const t of [d.mensagens[0], d.avisos.join(" ")]) assert.match(t, /não combina com o serviço 171901.*exceção justificada por Contador Xavier \(CRC-PA 012345\/O-7\)/);
    assert.equal(d.excecaoNbs.par, par);
  }
  // sem o grupo IBS/CBS, a exceção se soma à outra confirmação
  assert.deepEqual(dec({}, 1, { ...emp(), cstIbsCbs: "", cClassTrib: "", cIndOp: "" }).pendencias, ["excecao-nbs", "sem-ibscbs"]);
  assert.equal(R.avisosConfiguracao(emp(), "2026-12-16").find((a) => a.campo === "cNBS").nivel, "aviso");
  assert.equal(dec({ cNBS: "109058000" }).situacao, "bloquear"); assert.equal(dec({ cTribNac: "172001" }).situacao, "bloquear"); // outro NBS, outro serviço
  const k = R.chaveConfirmacao(emp(), nota(), 1);
  h.s.registrarHistorico("excecaoNbs", par, () => null, "u");
  assert.equal(dec().situacao, "bloquear"); assert.notEqual(R.chaveConfirmacao(emp(), nota(), 1), k);
  assert.deepEqual(h.s.historico("excecaoNbs").map((l) => l.acao), ["declarar", "retirar"]);
  // tabela oficial nova: a exceção antiga não acompanha
  assert.match(R.excecaoNbs({ excecoesNbs: [{ ...excecao(), anexo: "outra" }] }, "171901", "113021100").motivo, /tabela oficial mudou/);
  // histórico adulterado: nenhuma exceção vale
  h.s.registrarHistorico("excecaoNbs", par, () => excecao(), "u"); fs.appendFileSync(path.join(h.s.atual.pasta, "excecoes-nbs.jsonl"), "{}\n");
  assert.match(dec().mensagens.join(" "), /alterado fora do EmiteJá/);
});

test("Exceção de NBS não contorna proibição legal, classificação, NBS inexistente, declaração de redução nem endereço do tomador", () => {
  const com = (nbs, cTribNac, mais = {}, base = PURO) => ({ ...base, cNBS: nbs, cTribNac, excecoesNbs: [{ ...excecao(), nbs, cTribNac, par: R.parNbs(cTribNac, nbs) }], ...mais });
  const barra = (emp, msg, d) => { for (const amb of [1, 2]) { const r = R.decidirIbsCbs(emp, nota(d), amb); assert.equal(r.situacao, "bloquear", String(msg)); assert.match(r.mensagens.join(" "), msg); } };
  assert.equal(R.decidirIbsCbs(com("113021100", "171901"), nota(), 1).situacao, "confirmar"); // a exceção em si funciona
  barra(com("113021100", "171901", { cIndOp: "020202" }), /020202.*não pode ser confirmado/);
  barra(com("113021100", "171901", { cClassTrib: "200028" }), /200028 não vale com o NBS 113021100.*Exceção de NBS não muda isso/);
  barra(com("113021100", "171901", { cstIbsCbs: "000" }), /pertence ao CST 200/);
  barra(com("113021100", "171901", { cIndOp: "" }), /E0860/);
  barra(com("888888888", "171901"), /E0316/);
  barra(com("113021100", "171901"), /E0239/, { toma: { nome: "X" } });
  barra(com("113021100", "171901", {}, EMP), /não há declaração/);                 // fora do DAS, a redução segue exigindo a declaração
  // redução que o anexo não dá ao serviço (17.01 não tem 200052) nem ao NBS em todos os itens dele
  barra(com("113022100", "170101"), /200052 não vale com o NBS 113022100/); barra(com("113031000", "171901"), /200052 não vale com o NBS 113031000/);
});

test("Exceção recusada pelo governo não vale mais, nem pode ser refeita ou reaberta com a revogação", () => {
  const rec = { ...excecao(), recusa: { em: "2026-12-23T12:00:00Z", nota: "DPS1", erros: ["E0316 · NBS inválido"] } }, h = nova(), par = rec.par;
  h.s.registrarHistorico("excecaoNbs", par, () => excecao(), "u"); h.s.registrarHistorico("excecaoNbs", par, () => rec, "Emissor Nacional", "recusar");
  assert.match(R.excecaoNbs(h.emp(), "171901", "113021100").motivo, /já recusou.*não vale contra a recusa do governo/);
  h.s.registrarHistorico("excecaoNbs", par, () => null, "u");
  assert.throws(() => h.s.registrarHistorico("excecaoNbs", par, (l) => excecao({}, l), "u"), /já recusou/);
  assert.deepEqual(h.s.historico("excecaoNbs").map((l) => l.acao), ["declarar", "recusar", "retirar"]);
  assert.deepEqual(R.recusasDeNbs(["E0316 · x", "E0314 · cTribMun", "E9999 · O código NBS informado", "E0322"]), ["E0316 · x", "E9999 · O código NBS informado", "E0322"]);
});

// ---------- 4.5 ----------
test("Conferência das alíquotas: Simples puro e MEI recebem o valor como informativo, sem imposto fora do DAS", () => {
  const xml = "<NFSe><IBSCBS><valores><uf><pIBSUF>0.05</pIBSUF></uf><mun><pIBSMun>0.05</pIBSMun></mun><fed><pCBS>11.2</pCBS></fed></valores></IBSCBS></NFSe>", f = (comp, reg) => R.conferirNfse(xml, comp, reg);
  for (const reg of [1, "mei"]) for (const comp of ["2026-12", "2027-01"]) assert.match(f(comp, reg).aviso, /só informativos: esta empresa recolhe pelo DAS e nada é devido por fora dele/);
  assert.match(f("2027-03", 2).aviso + f("2026-12", 2).aviso, /A CBS desta nota é só informativa/);
  for (const reg of [3, "normal"]) assert.doesNotMatch(f("2026-12", reg).aviso, /informativ/);
});
