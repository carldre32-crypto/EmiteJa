// Regime tributário (src/regime.js), direito à redução (src/beneficio.js) e o efeito deles na DPS, na regra de emissão,
// na prévia e na conferência. Funções puras, sem rede. Fundamentos citados em cada arquivo.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let R, TMP;
before(async () => {
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-regras-"));
  const out = path.join(TMP, "r.cjs");
  await build({ stdin: { contents: 'export * from "./src/regime.js"; export * from "./src/beneficio.js"; export { decidirIbsCbs, avisosConfiguracao, chaveConfirmacao } from "./src/ibscbs-regra.js"; export { previaIbsCbs, classificacaoDaNota } from "./src/ibscbs-previa.js"; export { conferirNfse } from "./src/ibscbs.js"; export { montarDps } from "./src/nfse.js"; export { montarNFe } from "./src/nfe.js"; export { faltasNfse, faltasNfe, pct } from "./src/faltas.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".pem": "text" }, logLevel: "error" });
  R = require(out);
});

const BASE = { cnpj: "11343899000161", cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: 5, pTotTribSN: 6, cMun: "1501402", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0" };
const PURO = { ...BASE, crt: 1, regIbsCbs: "1" }, HIBRIDO = { ...PURO, regIbsCbs: "2", regIbsCbsDesde: "2027-01" }, REGULAR_SN = { ...PURO, regIbsCbs: "3", regIbsCbsDesde: "2027-01" };
const NORMAL = { ...BASE, crt: 3 }, MEI = { ...BASE, crt: 4 }, SUBLIMITE = { ...BASE, crt: 2, regIbsCbs: "1", sublimiteDesde: "2026-07" };
const TOMA = { doc: "44641193000135", nome: "TOMADOR", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cMun: "1501402" };
const nota = (competencia, mais = {}) => ({ competencia, valor: 1000, descricao: "SERVICOS CONTABEIS", retencao: 1, toma: TOMA, ...mais });
const REQ = { profissaoListada: true, sociosHabilitados: true, semSocioPj: true, naoSociaDePj: true, semOutraAtividade: true, prestadoPelosSocios: true };
const HOJE = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), FIM = `${Number(HOJE.slice(0, 4)) + 1}${HOJE.slice(4)}`.replace("-02-29", "-03-01"); // 12 meses, o máximo
const declarar = (mais = {}) => R.montarDeclaracao({ cClassTrib: "200052", requisitos: REQ, responsavel: "Contador Xavier", registro: "CRC-PA 012345/O-7", inicio: "2026-01-01", fim: FIM, ...mais }, "u em pc");
const comDireito = (emp, mais) => ({ ...emp, beneficios: [declarar(mais)] });
const dps = (emp, d, extra = {}) => R.montarDps(emp, d, { tpAmb: 2, serie: 1, nDPS: 1, ...extra }).xml;
const previa = (emp, d) => { const reg = R.regimeDaEmpresa(emp, d.competencia), classificacao = R.classificacaoDaNota(emp, d);
  return R.previaIbsCbs({ competencia: d.competencia, valor: d.valor, classificacao, nbs: emp.cNBS, regime: reg.apuracao, simples: reg.opSimpNac !== 1, direito: R.direitoReducao(emp, classificacao.cClassTrib, d.competencia, reg) }); };

test("Regime: uma função para todos (puro, híbrido, regular, normal, MEI e excesso de sublimite), pela data", () => {
  const v = (emp, m) => { const r = R.regimeDaEmpresa(emp, m); return [r.codigo, r.opSimpNac, r.regAp, r.regApTribSN, r.ibsFora, r.cbsFora]; };
  assert.deepEqual(v(PURO, "2026-12"), ["puro", 3, 1, 1, false, false]);
  assert.deepEqual(v(PURO, "2027-03-10"), ["puro", 3, 1, 1, false, false]);
  assert.deepEqual(v(HIBRIDO, "2027-01"), ["hibrido", 3, 2, 1, true, false]);
  assert.deepEqual(v(REGULAR_SN, "2027-01"), ["regular-sn", 3, 3, 1, true, true]);
  // em 2026 a opção não tem efeito, nem com data antiga ou vazia no cadastro (LC 214, art. 348, III, c)
  for (const desde of ["2026-01", ""]) assert.equal(R.regimeDaEmpresa({ ...REGULAR_SN, regIbsCbsDesde: desde }, "2026-12-31").codigo, "puro");
  assert.equal(R.regimeDaEmpresa({ ...HIBRIDO, regIbsCbsDesde: "2027-07" }, "2027-06-30").codigo, "puro");
  assert.deepEqual(v(NORMAL, "2026-10"), ["normal", 1, null, 1, true, true]);
  assert.deepEqual(v(MEI, "2027-03"), ["mei", 2, null, 1, false, false]);
  // excesso de sublimite: ISS fora do DAS desde o mês informado; IBS só a partir de 2027; a CBS continua no DAS
  assert.deepEqual(v(SUBLIMITE, "2026-06-30"), ["puro", 3, 1, 1, false, false]);
  assert.deepEqual(v(SUBLIMITE, "2026-07-01"), ["puro", 3, 1, 2, false, false]);
  assert.deepEqual(v(SUBLIMITE, "2027-03-01"), ["hibrido", 3, 2, 2, true, false]);
  assert.match(R.regimeDaEmpresa({ ...SUBLIMITE, sublimiteDesde: "" }, "2026-07").pendencia, /informe em Configuração o mês/);
  assert.match(R.regimeDaEmpresa({ ...PURO, opSimpNac: 1 }, "2026-07").pendencia, /não combina com o regime/);
  assert.match(R.regimeDaEmpresa({ ...PURO, crt: 9 }, "2026-07").pendencia, /inválido/);
  // a tela recebe o texto desta função: ela não pode depender de nada de fora
  assert.equal(new Function(`return (${R.regimeDaEmpresa.toString()})`)()(SUBLIMITE, "2027-03").regAp, 2);
});

test("1. Simples puro: sai em 2026 e 2027, classificação só identifica, sem redução, alíquota nem declaração", () => {
  for (const c of ["2026-12-01", "2027-01-05", "2027-03-01"]) {
    assert.equal(R.decidirIbsCbs(PURO, nota(c), 1).situacao, "ok", c);
    const p = previa(PURO, nota(c));
    assert.equal(p.situacao, "no-das"); assert.equal(p.valores, null); assert.equal(p.aliquotas, null); assert.equal(p.direito.exige, false);
    assert.match(dps(PURO, nota(c)), /<opSimpNac>3<\/opSimpNac><regApTribSN>1<\/regApTribSN><regEspTrib>/);
  }
  assert.ok(!R.avisosConfiguracao(PURO, "2027-03-01").some((a) => a.nivel === "bloqueio"));
});

test("2. Híbrido e regular do Simples: bloqueados a partir de 2027, nos dois ambientes, até a Release 4; prontos com ela ligada", () => {
  for (const emp of [HIBRIDO, REGULAR_SN]) for (const tpAmb of [1, 2])
    assert.throws(() => dps(emp, nota("2027-03-01"), { tpAmb }), /regApIBSCBSSN.*Release 4/);
  assert.match(dps({ ...HIBRIDO, cAtvSN: 7 }, nota("2027-03-01"), { release4: true }), /<regApIBSCBSSN>2</);
  // híbrido: só o IBS é calculado, e a redução também precisa da declaração
  assert.equal(previa(HIBRIDO, nota("2027-03-01")).valores, null);
  const h = previa(comDireito(HIBRIDO), nota("2027-03-01"));
  assert.equal(h.valores.cbs, null); assert.equal(h.valores.ibs, 0.7);
  // em 2026 a opção não muda nada: segue o Simples puro
  assert.equal(previa(REGULAR_SN, nota("2026-12-01")).situacao, "no-das");
});

test("3 e 5. Regime regular com o direito declarado: redução de 30% na conta e nota liberada", () => {
  const emp = comDireito(NORMAL), p = previa(emp, nota("2027-03-01"));
  assert.equal(R.decidirIbsCbs(emp, nota("2027-03-01"), 1).situacao, "ok");
  assert.deepEqual([p.aliquotas.cbs.cheia, p.aliquotas.cbs.reducao, p.aliquotas.cbs.efetiva, p.valores.cbs], [10.4, 30, 7.28, 72.8]);
  assert.match(dps(emp, nota("2027-03-01")), /<opSimpNac>1<\/opSimpNac><regEspTrib>/);
  assert.equal(p.direito.declaracao.responsavel, "Contador Xavier");
  assert.deepEqual(p.direito.declaracao.requisitos.map((r) => r.id), Object.keys(REQ));
});

test("6. Regime regular sem o direito: a redução não é calculada e a nota não sai; CNAE, NBS e cClassTrib não bastam", () => {
  for (const tpAmb of [1, 2]) {
    const d = R.decidirIbsCbs(NORMAL, nota("2026-12-01"), tpAmb);
    assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens.join(" "), /não há declaração.*art\. 127, caput e § 1º, II/);
  }
  const p = previa(NORMAL, nota("2026-12-01"));
  assert.equal(p.valores, null); assert.equal(p.situacao, "sem-calculo"); assert.ok(p.avisos.some((a) => a.campo === "direito"));
  assert.ok(R.avisosConfiguracao(NORMAL, "2026-12-01").some((a) => a.campo === "beneficio" && a.nivel === "bloqueio"));
  // tributação integral (000001) para o NBS que o Anexo VIII só liga à redução: teste confirma, produção espera a apuração
  const cheia = { ...NORMAL, cstIbsCbs: "000", cClassTrib: "000001" };
  assert.deepEqual(R.decidirIbsCbs(cheia, nota("2026-12-01"), 2).pendencias, ["sem-reducao"]);
  assert.equal(R.decidirIbsCbs(cheia, nota("2026-12-01"), 1).situacao, "bloquear");
  assert.equal(R.decidirIbsCbs({ ...cheia, crt: 1 }, nota("2026-12-01"), 2).situacao, "bloquear"); // no Simples puro nada muda
});

test("Declaração: cada requisito do art. 127 é obrigatório; educação física tem regra própria (§ 3º); responsável e validade", () => {
  for (const k of Object.keys(REQ)) assert.throws(() => declarar({ requisitos: { ...REQ, [k]: false } }), /falta confirmar 1 requisito/, k);
  assert.throws(() => declarar({ requisitos: { ...REQ, semSocioPj: "sim" } }), /falta confirmar/);   // só o "true" marcado vale
  assert.deepEqual(declarar({ requisitos: { educacaoFisica: true } }).requisitos.map((r) => r.id), ["educacaoFisica"]);
  assert.throws(() => declarar({ responsavel: " " }), /contador responsável/);
  assert.throws(() => declarar({ fim: "2026-02-30" }), /início e o fim/);
  assert.throws(() => declarar({ fim: "2025-12-31" }), /antes do início/);
  assert.throws(() => declarar({ cClassTrib: "000001" }), /não tem redução/);
  // a declaração de um código não vale para outro
  assert.equal(R.direitoReducao(comDireito(NORMAL), "200028", "2026-12-01", R.regimeDaEmpresa(NORMAL, "2026-12")).ok, false);
});

test("7. Benefício fora da vigência: antes do início e depois do fim a nota não sai", () => {
  const emp = comDireito(NORMAL, { inicio: "2026-11-01" }), dia = (n) => new Date(Date.parse(FIM + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  assert.equal(R.decidirIbsCbs(emp, nota(FIM), 1).situacao, "ok");
  for (const c of ["2026-10-31", dia(1)]) {
    const d = R.decidirIbsCbs(emp, nota(c), 1);
    assert.equal(d.situacao, "bloquear", c); assert.match(d.mensagens.join(" "), new RegExp(`vale de 01/11/2026 a ${FIM.split("-").reverse().join("/")}`));
    assert.equal(previa(emp, nota(c)).valores, null, c);
  }
});

test("4. MEI: valor fixo no DAS, sem declaração, e a conferência da nota autorizada não dá alerta falso", () => {
  assert.equal(R.decidirIbsCbs(MEI, nota("2027-03-01"), 1).situacao, "ok");
  assert.equal(previa(MEI, nota("2027-03-01")).valores, null);
  assert.match(dps(MEI, nota("2027-03-01")), /<opSimpNac>2<\/opSimpNac><regEspTrib>0</);
  const xml = `<NFSe><infNFSe><IBSCBS><valores><uf><pIBSUF>0.1</pIBSUF></uf><mun><pIBSMun>0</pIBSMun></mun><fed><pCBS>11.2</pCBS></fed></valores></IBSCBS></infNFSe></NFSe>`;
  assert.equal(R.conferirNfse(xml, "2027-03-01", R.regimeDaEmpresa(MEI, "2027-03").apuracao).ok, true);
  assert.equal(R.conferirNfse(xml, "2027-03-01", R.regimeDaEmpresa(NORMAL, "2027-03").apuracao).ok, false);
});

test("Excesso de sublimite: ISS fora do DAS na DPS, bloqueio sem o mês e a partir de 2027 (IBS fora do DAS)", () => {
  assert.match(dps(SUBLIMITE, nota("2026-12-01")), /<regApTribSN>2<\/regApTribSN>[\s\S]*<pAliq>5\.00<\/pAliq>/);
  assert.doesNotMatch(dps(SUBLIMITE, nota("2026-06-01")), /<regApTribSN>2|<pAliq>/);
  assert.throws(() => dps(SUBLIMITE, nota("2027-03-01")), /excesso de sublimite/);
  const sem = { ...SUBLIMITE, sublimiteDesde: "" };
  assert.throws(() => dps(sem, nota("2026-12-01")), /informe em Configuração o mês/);
  assert.equal(R.decidirIbsCbs(sem, nota("2026-12-01"), 1).situacao, "bloquear");
  assert.ok(R.avisosConfiguracao(sem, "2026-12-01").some((a) => a.campo === "crt" && a.nivel === "bloqueio"));
});

test("8 e 9. cIndOp e NBS: inexistente, de imóvel sem o grupo (E0932) e NBS incompatível não passam em produção", () => {
  const d = (mais, tpAmb = 1) => R.decidirIbsCbs({ ...PURO, ...mais }, nota("2026-12-01"), tpAmb);
  assert.match(d({ cIndOp: "999999" }).mensagens.join(" "), /E0901/);
  for (const c of ["020101", "020201", "020301", "020401"]) {
    assert.equal(d({ cIndOp: c }).situacao, "bloquear", c); assert.match(d({ cIndOp: c }).mensagens.join(" "), /E0932/, c);
    assert.ok(d({ cIndOp: c }, 2).pendencias.includes("sem-imovel"), c);
  }
  assert.doesNotMatch(d({ cIndOp: "020101", cTribNac: "070201", cNBS: "" }).mensagens.join(" "), /E0932/);  // serviço dispensado do grupo
  assert.match(d({ cNBS: "109058000", cClassTrib: "200028" }).mensagens.join(" "), /só admite cClassTrib/);
  assert.match(d({ cNBS: "999999999" }).mensagens.join(" "), /NBS 999999999/);
  // Configuração com indicador diferente do Anexo VIII: o aviso aponta o certo, sem trocar
  assert.match(R.avisosConfiguracao({ ...PURO, cIndOp: "020202" }, "2026-12-01").map((a) => a.texto).join(" "), /relaciona ao NBS 113022100 o 100301/);
});

test("Endereço do tomador: obrigatório com cIndOp de local do tomador (E0239); não exigido nos outros", () => {
  for (const [campo, nome] of [["doc", "CPF ou CNPJ válido"], ["numero", "número"], ["cMun", "código IBGE"], ["cep", "CEP"], ["logradouro", "logradouro"], ["bairro", "bairro"]]) {
    const d = R.decidirIbsCbs(PURO, nota("2026-12-01", { toma: { ...TOMA, [campo]: "" } }), 1);
    assert.equal(d.situacao, "bloquear", campo); assert.match(d.mensagens.join(" "), new RegExp(`E0239\\)\\. Falta no tomador: ${nome}`), campo);
  }
  assert.equal(R.decidirIbsCbs(PURO, nota("2026-12-01", { toma: undefined }), 1).situacao, "bloquear");
  assert.equal(R.decidirIbsCbs({ ...PURO, cIndOp: "100302" }, nota("2026-12-01", { toma: { doc: TOMA.doc, nome: "X" } }), 1).situacao, "ok");
});

test("020202 na contabilidade: bloqueia no teste e na produção, sem confirmação, e orienta 100301", () => {
  const errada = { ...PURO, cIndOp: "020202" }, copia = structuredClone(errada);
  const casos = [[errada, {}], [{ ...errada, cNBS: "109058000" }, {}], [{ ...errada, cTribNac: "171902" }, {}], [PURO, { ibsCbs: { cst: "200", cClassTrib: "200052", cIndOp: "020202" } }], [comDireito({ ...NORMAL, cIndOp: "020202" }), {}]];
  for (const [emp, mais] of casos) for (const tpAmb of [1, 2, undefined]) for (const comp of ["2026-12-01", "2027-01-04"]) {
    const d = R.decidirIbsCbs(emp, nota(comp, mais), tpAmb), t = d.mensagens.join(" ");
    assert.equal(d.situacao, "bloquear"); assert.deepEqual(d.pendencias, []);                    // sem pendência não há o que confirmar
    assert.match(t, /020202.*bem imóvel.*art\. 11, II.*Use 100301.*Anexo VIII/); assert.doesNotMatch(t, /pode sair com confirmação|E0932/);
  }
  assert.deepEqual(errada, copia);                                                               // nada é trocado sozinho
  assert.ok(R.avisosConfiguracao(errada, "2026-12-01").some((a) => a.nivel === "bloqueio" && /Use 100301/.test(a.texto)));
  // o que falta no tomador para o 100301 já aparece junto; com 100301 e tomador completo a nota sai
  assert.match(R.decidirIbsCbs(errada, nota("2026-12-01", { toma: { ...TOMA, cep: "" } }), 2).mensagens.join(" "), /Use 100301.*E0239\)\. Falta no tomador: CEP/);
  for (const tpAmb of [1, 2]) assert.equal(R.decidirIbsCbs(PURO, nota("2026-12-01"), tpAmb).situacao, "ok");
});

test("020202 em operação imobiliária legítima: não cai no bloqueio da contabilidade e segue as próprias regras", () => {
  const obra = { ...PURO, cNBS: "101021100", cClassTrib: "200046", cIndOp: "020202" };             // Anexo VIII: NBS 1.0102.11.00, item 07.02, 020202
  const dispensado = (tpAmb) => R.decidirIbsCbs({ ...obra, cTribNac: "070201" }, nota("2026-12-01"), tpAmb);
  const teste = dispensado(2); assert.equal(teste.situacao, "confirmar"); assert.deepEqual(teste.pendencias, ["cindop-divergente"]);
  const prod = dispensado(1); assert.equal(prod.situacao, "bloquear"); assert.match(prod.mensagens.join(" "), /não vale no período atual pelo Anexo I/);
  const limpeza = { ...PURO, cTribNac: "071001", cNBS: "124069000", cClassTrib: "000001", cstIbsCbs: "000", cIndOp: "020202" }; // item 07.10: exige o grupo de imóvel
  assert.deepEqual(R.decidirIbsCbs(limpeza, nota("2026-12-01"), 2).pendencias, ["cindop-divergente", "sem-imovel"]);
  assert.match(R.decidirIbsCbs(limpeza, nota("2026-12-01"), 1).mensagens.join(" "), /E0932/);
  for (const e of [obra, limpeza]) for (const t of [1, 2]) assert.doesNotMatch(R.decidirIbsCbs({ ...e, cTribNac: e === obra ? "070201" : e.cTribNac }, nota("2026-12-01"), t).mensagens.join(" "), /contabilidade|100301/);
});

test("Tomador com CPF: dígitos verificadores conferidos (E0239)", () => {
  const d = (doc) => R.decidirIbsCbs(PURO, nota("2026-12-01", { toma: { ...TOMA, doc } }), 2);
  assert.equal(d("529.982.247-25").situacao, "ok");
  for (const ruim of ["52998224724", "11111111111", "5299822472", "44641193000134", "ABC"]) assert.match(d(ruim).mensagens.join(" "), /E0239\)\. Falta no tomador: CPF ou CNPJ válido/, ruim);
});

test("NF-e: fora do DAS o grupo IBS/CBS falta (Ato Conjunto 4/2026); Simples puro e MEI seguem", () => {
  assert.match(R.faltaIbsCbsNaNfe(NORMAL, "2026-12-22"), /art\. 1º, I/);
  assert.match(R.faltaIbsCbsNaNfe(HIBRIDO, "2027-01-02"), /híbrida.*01\/03\/2027/);
  for (const e of [PURO, MEI, HIBRIDO]) assert.equal(R.faltaIbsCbsNaNfe(e, "2026-12-22"), "");
});

// Ato Conjunto 4/2026, art. 1º, I e § 1º, II (redação do Ato 7/2026): NF-e do Simples em 01/03/2027.
const FALTA = (e, data) => R.faltaIbsCbsNaNfe(e, data);
for (const [nome, emp, quem] of [["Simples puro", PURO, /para o Simples Nacional desde 01\/03\/2027/], ["MEI", MEI, /para o MEI, optante do Simples Nacional, desde 01\/03\/2027/]])
  test(`NF-e, ${nome}: livre com aviso até 28/02/2027, bloqueada desde 01/03/2027`, () => {
    for (const d of ["2026-12-22", "2026-12-31", "2027-01-01", "2027-02-28", "2027-02-28T23:59:59-03:00"]) {
      assert.equal(FALTA(emp, d), "", d); assert.match(R.avisoIbsCbsNaNfe(emp, d), /A partir de 01\/03\/2027.*bloqueada em produção em 01\/03\/2027/, d);
    }
    for (const d of ["2027-03-01", "2027-03-01T00:00:00-03:00", "2027-12-31"]) { assert.match(FALTA(emp, d), quem, d); assert.match(FALTA(emp, d), /§ 1º, II.*Ato Conjunto 7\/2026/); assert.doesNotMatch(FALTA(emp, d), /03\/08\/2026/); assert.equal(R.avisoIbsCbsNaNfe(emp, d), "", d); }
  });
for (const [nome, emp, quem] of [["híbrido", HIBRIDO, /é híbrida e paga o IBS fora do DAS/], ["regular do Simples", REGULAR_SN, /paga o IBS e a CBS pelo regime regular/], ["excesso de sublimite", SUBLIMITE, /passou do sublimite/]])
  test(`NF-e, ${nome}: bloqueada desde 01/01/2027, com a data do Simples na mensagem`, () => {
    for (const d of ["2026-12-22", "2026-12-31T23:59:59-03:00"]) { assert.equal(FALTA(emp, d), "", d); assert.match(R.avisoIbsCbsNaNfe(emp, d), /bloqueada em produção em 01\/01\/2027/, d); }
    for (const d of ["2027-01-01", "2027-02-28", "2027-03-01"]) { assert.match(FALTA(emp, d), quem, d); assert.match(FALTA(emp, d), /a partir de 01\/03\/2027.*desde 01\/01\/2027, por segurança/); assert.doesNotMatch(FALTA(emp, d), /03\/08\/2026/); assert.equal(R.avisoIbsCbsNaNfe(emp, d), "", d); }
  });
test("NF-e, aviso: regime normal e cadastro com pendência não recebem o aviso do Simples; opção só a partir de julho para em março", () => {
  for (const e of [NORMAL, { ...PURO, regIbsCbs: "" }, {}]) assert.equal(R.avisoIbsCbsNaNfe(e, "2026-12-22"), "");
  assert.match(R.avisoIbsCbsNaNfe({ ...HIBRIDO, regIbsCbsDesde: "2027-07" }, "2027-02-28"), /em produção em 01\/03\/2027/);
  assert.match(FALTA({ ...HIBRIDO, regIbsCbsDesde: "2027-07" }, "2027-03-01"), /para o Simples Nacional desde/);
});

test("A confirmação de uma nota cai se mudar a opção do regime, o sublimite ou a declaração", () => {
  const k = (e) => R.chaveConfirmacao(e, nota("2026-12-01"), 2);
  assert.equal(new Set([k(PURO), k(HIBRIDO), k({ ...PURO, sublimiteDesde: "2026-07" }), k(comDireito(PURO))]).size, 4);
});

test("DPS de todos os regimes é válida no XSD oficial 1.02", { skip: spawnSync("xmllint", ["--version"]).error && "xmllint não instalado" }, () => {
  const xsd = path.join(RAIZ, "scripts/xsd/1.02-acbr/DPS_v1.02.xsd");
  for (const [nome, emp, comp] of [["puro 2026", PURO, "2026-12-01"], ["puro 2027", PURO, "2027-03-01"], ["opção em 2026", REGULAR_SN, "2026-12-01"], ["sublimite 2026", SUBLIMITE, "2026-12-01"], ["MEI", MEI, "2027-03-01"], ["normal", comDireito(NORMAL), "2027-03-01"]]) {
    const f = path.join(TMP, "dps.xml"); fs.writeFileSync(f, dps(emp, nota(comp)));
    const r = spawnSync("xmllint", ["--noout", "--schema", xsd, f], { encoding: "utf8" });
    assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
  }
});

// ---------- nada presumido (revisão do PR 27) ----------
const NFE_EMP = { ...PURO, ie: "151234567", razao: "EMPRESA", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cep: "66010000", municipio: "Belém", uf: "PA", natOp: "Venda", cfop: "5102", csosn: "102", cstPis: "07", cstCofins: "07" };
const NFE = { dest: { doc: "11222333000181", nome: "CLIENTE", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belém", uf: "PA", cMun: "1501402" },
  itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", origem: "0", qtd: 2, vu: 10 }], pagamento: "17", frete: 9, presenca: 1, consumidorFinal: 1 };
const nfe = (emp, d = NFE) => R.montarNFe(emp, d, { tpAmb: 2, serie: 1, numero: 1 }).xml;

test("CRT ausente: pendência, nenhum regime presumido, e nem NFS-e nem NF-e são montadas", () => {
  for (const crt of [undefined, null, "", 0]) for (const data of ["", "2026-12-01", "2027-03-01"]) {
    const r = R.regimeDaEmpresa({ ...PURO, crt }, data);
    assert.deepEqual([r.codigo, r.opSimpNac, r.regAp, r.apuracao, r.ibsFora, r.cbsFora], ["", null, null, null, false, false], `${crt} ${data}`);
    assert.match(r.pendencia, /Falta informar o regime tributário \(CRT\)/);
  }
  const sem = { ...NFE_EMP, crt: "" };
  for (const tpAmb of [1, 2]) {
    assert.throws(() => dps(sem, nota("2026-12-01"), { tpAmb }), /\(CRT\)/);
    const d = R.decidirIbsCbs(sem, nota("2026-12-01"), tpAmb); assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens[0], /\(CRT\)/);
  }
  assert.throws(() => nfe(sem), /\(CRT\)/); assert.match(R.faltaIbsCbsNaNfe(sem, "2026-12-01"), /\(CRT\)/);
  assert.ok(R.avisosConfiguracao(sem, "2026-12-22").some((a) => a.campo === "crt" && a.nivel === "bloqueio"));
  assert.equal(R.regimeDaEmpresa(undefined, "2026-12").opSimpNac, null);
});

test("Opção do IBS/CBS ausente: não vira Simples puro; a NFS-e para e a NF-e só para a partir de 2027", () => {
  for (const crt of [1, 2]) for (const regIbsCbs of [undefined, "", 0, "7"]) {
    const r = R.regimeDaEmpresa({ ...SUBLIMITE, crt, regIbsCbs }, "2026-12-01");
    assert.deepEqual([r.codigo, r.opSimpNac, r.regAp, r.apuracao], ["", 3, null, null]); assert.match(r.pendencia, /não presume o Simples puro/);
  }
  const sem = { ...NFE_EMP, regIbsCbs: "" };
  for (const c of ["2026-12-01", "2027-03-01"]) { assert.throws(() => dps(sem, nota(c)), /não presume o Simples puro/); assert.equal(R.decidirIbsCbs(sem, nota(c), 1).situacao, "bloquear"); }
  assert.ok(nfe(sem)); assert.equal(R.faltaIbsCbsNaNfe(sem, "2026-12-31"), ""); assert.match(R.faltaIbsCbsNaNfe(sem, "2027-01-01"), /não presume/);
  // normal e MEI não têm essa opção: nada é pedido
  for (const e of [NORMAL, MEI]) assert.equal(R.regimeDaEmpresa({ ...e, regIbsCbs: "" }, "2027-03").pendencia, "");
  // a conferência da nota autorizada não compara IBS/CBS sem saber o regime
  const xml = `<NFSe><IBSCBS><valores><uf><pIBSUF>9</pIBSUF></uf><fed><pCBS>9</pCBS></fed></valores></IBSCBS></NFSe>`;
  assert.equal(R.conferirNfse(xml, "2027-04-01", null).ok, true);
});

test("Valor de cadastro antigo ainda não confirmado conta como não informado", () => {
  assert.match(R.regimeDaEmpresa({ ...PURO, aConfirmar: ["crt"] }, "2026-12").pendencia, /versão antiga.*Confirme o regime/);
  assert.match(R.regimeDaEmpresa({ ...PURO, aConfirmar: ["regIbsCbs"] }, "2026-12").pendencia, /marcava Simples puro sozinha/);
  assert.throws(() => dps({ ...PURO, aConfirmar: ["cMun"] }, nota("2026-12-01")), /município da empresa.*confirme o valor antigo "1501402"/);
  assert.ok(dps({ ...PURO, aConfirmar: ["csosn", "cfop"] }, nota("2026-12-01")));     // campos só da NF-e não param a NFS-e
  assert.throws(() => nfe({ ...NFE_EMP, aConfirmar: ["csosn"] }), /CSOSN \(confirme o valor antigo "102"\)/);
});

test("Nenhum campo fiscal obrigatório é preenchido sozinho: cada um que falta é dito pelo nome", () => {
  const erroDps = (emp, d, re) => assert.throws(() => dps(emp, d), re);
  const n = nota("2026-12-01");
  erroDps({ ...PURO, cMun: "" }, n, /município da empresa/);
  for (const v of ["", undefined, "abc"]) erroDps({ ...PURO, pTotTribSN: v }, n, /% total de tributos do Simples/);
  assert.match(dps({ ...PURO, pTotTribSN: "0" }, n), /<pTotTribSN>0\.00</); assert.match(dps({ ...PURO, pTotTribSN: "15,5" }, n), /<pTotTribSN>15\.50</);
  erroDps(PURO, { ...n, retencao: undefined }, /se o ISS é retido/); erroDps(PURO, { ...n, competencia: "" }, /competência/);
  erroDps(PURO, { ...n, toma: { ...TOMA, numero: "" } }, /número do endereço do cliente/);
  const normal = comDireito(NORMAL);
  for (const k of ["regEspTrib", "pTotTribFed", "pTotTribEst", "pTotTribMun"]) erroDps({ ...normal, [k]: "" }, n, k === "regEspTrib" ? /regime especial do ISS/ : /% aproximado de tributos/);
  assert.match(dps({ ...normal, pTotTribFed: "13,45" }, n), /<pTotTribFed>13\.45<\/pTotTribFed><pTotTribEst>0\.00</);
  erroDps({ ...SUBLIMITE, regEspTrib: "" }, n, /regime especial do ISS/);
  assert.ok(dps({ ...PURO, regEspTrib: "" }, n));                                      // ISS no DAS: o campo é sempre 0
  // NF-e
  assert.match(nfe(NFE_EMP), /<orig>0<\/orig><CSOSN>102</);
  for (const [k, re] of [["csosn", /CSOSN/], ["cstPis", /CST do PIS/], ["cstCofins", /CST do COFINS/], ["cfop", /CFOP/], ["natOp", /natureza/], ["cMun", /município da empresa/], ["uf", /município da empresa/]]) assert.throws(() => nfe({ ...NFE_EMP, [k]: "" }), re, k);
  assert.throws(() => nfe({ ...NFE_EMP, uf: "SP" }), /só atende empresas do PA/);
  for (const [k, re] of [["pagamento", /forma de pagamento/], ["frete", /frete/], ["presenca", /tipo de venda/], ["consumidorFinal", /consumidor final/]]) assert.throws(() => nfe(NFE_EMP, { ...NFE, [k]: undefined }), re, k);
  assert.throws(() => nfe(NFE_EMP, { ...NFE, itens: [{ ...NFE.itens[0], origem: "" }] }), /origem do produto 1/);
  const n3 = { ...NFE_EMP, crt: 3, cstIcms: "00", aliqIcms: "19", cstPis: "01", aliqPis: "0,65", cstCofins: "01", aliqCofins: "3" };
  assert.match(nfe(n3), /<pPIS>0\.6500</);
  for (const [k, re] of [["cstIcms", /CST do ICMS/], ["aliqIcms", /alíquota do ICMS/], ["aliqPis", /alíquota do PIS/], ["aliqCofins", /alíquota do COFINS/]]) assert.throws(() => nfe({ ...n3, [k]: "" }), re, k);
});

test("Cada redução da NFS-e tem requisitos próprios do seu artigo; sem requisitos mapeados não há declaração", () => {
  const nbs = require(path.join(RAIZ, "src/anexo-viii.json")).nbs, tab = require(path.join(RAIZ, "src/lc214-dados.json")).classTrib;
  const doAnexo = [...new Set(Object.values(nbs).flatMap((v) => v.cClassTrib))].filter((c) => R.temReducao(c) && tab[c].nfse !== false);
  assert.equal(doAnexo.length, 21);
  const conjuntos = new Set();
  for (const c of doAnexo) {
    const q = R.requisitosDe(c), artigo = tab[c].lc214.match(/\d+/)[0];
    assert.equal(q.naoMapeado, false, c); assert.ok(q.itens.length, c);
    assert.match(q.fundamento + " " + q.itens.map((i) => i.texto).join(" "), new RegExp(`\\b${artigo}\\b`), `${c}: fundamento ${q.fundamento} x art. ${artigo}`);
    conjuntos.add(q.itens.map((i) => i.texto).join("|"));
    const base = { cClassTrib: c, requisitos: Object.fromEntries(q.itens.map((i) => [i.id, true])) };
    assert.deepEqual(declarar(base).requisitos, q.itens.map(({ id, texto }) => ({ id, texto })), c);
    for (const i of q.itens) assert.throws(() => declarar({ ...base, requisitos: { ...base.requisitos, [i.id]: false } }), /falta confirmar 1 requisito/, `${c} ${i.id}`);
    if (c !== "200052") assert.throws(() => declarar({ cClassTrib: c }), /falta confirmar/, `${c}: os requisitos do art. 127 não servem`);
  }
  assert.equal(conjuntos.size, doAnexo.length);                                       // nenhum conjunto repetido
  // redução fora do mapa: não declara e a nota não sai fora do DAS; a confirmação genérica antiga não existe mais
  assert.throws(() => declarar({ cClassTrib: "200055", requisitos: { requisitosLegais: true } }), /não pode ser declarado.*autônomo/);
  assert.match(R.direitoReducao({ beneficios: [{ cClassTrib: "200055", inicio: "2020-01-01", fim: "2030-01-01", em: "2026-12-01T12:00:00Z" }] }, "200055", "2026-12-01", R.regimeDaEmpresa(NORMAL, "2026-12")).motivo, /não pode ser declarado.*autônomo/);
});

test("Todas as reduções da tabela oficial: requisitos do próprio artigo ou o motivo de não ter; declarar uma não libera outra", () => {
  const tab = require(path.join(RAIZ, "src/lc214-dados.json")).classTrib, todas = R.comReducao(), sem = todas.filter((c) => R.requisitosDe(c).naoMapeado);
  assert.equal(todas.length, 66); assert.deepEqual(sem, ["200055", "200056", "410028", "410029", "410030", "410031"]);
  for (const c of sem) { assert.ok(!R.requisitosDe(c).itens.length); assert.doesNotMatch(R.requisitosDe(c).motivo, /falta analisar/, c); }
  const vistos = new Set();
  for (const c of todas.filter((x) => !sem.includes(x))) {
    const q = R.requisitosDe(c), artigo = tab[c].lc214.match(/\d+/)[0], itens = [...q.itens, ...(q.alternativa ? [q.alternativa] : [])];
    assert.match(q.fundamento + " " + itens.map((i) => i.texto).join(" "), new RegExp(`\\b${artigo}\\b`), c);
    assert.equal(new Set(itens.map((i) => i.id)).size, itens.length, c);
    if (tab[c].anexo && !/§ [34]º/.test(tab[c].lc214)) assert.match(itens.map((i) => i.texto).join(" "), new RegExp(`Anexo ${tab[c].anexo}\\b`), `${c}: anexo ${tab[c].anexo}`);
    vistos.add(q.itens.map((i) => i.texto).join("|"));
  }
  assert.equal(vistos.size, todas.length - sem.length);
  // a declaração de uma redução de produto não dá direito ao 200052, e não faz o NBS da contabilidade aceitar outro código
  const q = R.requisitosDe("200034"), d = declarar({ cClassTrib: "200034", requisitos: Object.fromEntries(q.itens.map((i) => [i.id, true])) });
  assert.match(R.decidirIbsCbs({ ...NORMAL, beneficios: [d] }, nota("2026-12-01"), 1).mensagens.join(" "), /200052.*não há declaração/);
  assert.equal(R.decidirIbsCbs({ ...NORMAL, cClassTrib: "200034", beneficios: [d] }, nota("2026-12-01"), 2).situacao, "bloquear");
});

test("Responsável pela declaração: nome completo e CRC com UF e número", () => {
  for (const responsavel of ["Contador", "C. X", "José 123"]) assert.throws(() => declarar({ responsavel }), /nome completo/, responsavel);
  for (const registro of ["", "123", "CRC 012345", "CRC-XX 012345", "CRC-PA 000000", "CRC-PA"]) assert.throws(() => declarar({ registro }), /Informe o CRC/, registro);
  for (const [t, v] of [["CRC-PA 012345/O-7", "CRC-PA 012345/O-7"], ["crc pa 12345", "CRC-PA 012345"], ["1SP123456/O-8", "CRC-SP 123456/O-8"], ["PA-012.345/O", "CRC-PA 012345/O"]]) assert.equal(declarar({ registro: t }).registro, v);
  const d = declarar(); assert.equal(d.por, "u em pc"); assert.match(d.em, /^\d{4}-/);
});
