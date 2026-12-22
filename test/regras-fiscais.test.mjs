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
  await build({ stdin: { contents: 'export * from "./src/regime.js"; export * from "./src/beneficio.js"; export { decidirIbsCbs, avisosConfiguracao, chaveConfirmacao } from "./src/ibscbs-regra.js"; export { previaIbsCbs, classificacaoDaNota } from "./src/ibscbs-previa.js"; export { conferirNfse } from "./src/ibscbs.js"; export { montarDps } from "./src/nfse.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".pem": "text" }, logLevel: "error" });
  R = require(out);
});

const BASE = { cnpj: "11343899000161", cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: 5, pTotTribSN: 6 };
const PURO = { ...BASE, crt: 1 }, HIBRIDO = { ...PURO, regIbsCbs: "2", regIbsCbsDesde: "2027-01" }, REGULAR_SN = { ...PURO, regIbsCbs: "3", regIbsCbsDesde: "2027-01" };
const NORMAL = { ...BASE, crt: 3 }, MEI = { ...BASE, crt: 4 }, SUBLIMITE = { ...BASE, crt: 2, sublimiteDesde: "2026-07" };
const TOMA = { doc: "44641193000135", nome: "TOMADOR", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cMun: "1501402" };
const nota = (competencia, mais = {}) => ({ competencia, valor: 1000, descricao: "SERVICOS CONTABEIS", toma: TOMA, ...mais });
const REQ = { sociosHabilitados: true, semSocioPj: true, naoSociaDePj: true, semOutraAtividade: true, prestadoPelosSocios: true };
const declarar = (mais = {}) => R.montarDeclaracao({ cClassTrib: "200052", requisitos: REQ, responsavel: "Contador X", registro: "CRC-PA 1", inicio: "2026-01-01", fim: "2027-12-31", ...mais }, "u em pc");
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
  assert.equal(p.direito.declaracao.responsavel, "Contador X");
  assert.deepEqual(p.direito.declaracao.requisitos, Object.keys(REQ));
});

test("6. Regime regular sem o direito: a redução não é calculada e a nota não sai; CNAE, NBS e cClassTrib não bastam", () => {
  for (const tpAmb of [1, 2]) {
    const d = R.decidirIbsCbs(NORMAL, nota("2026-12-01"), tpAmb);
    assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens.join(" "), /não há declaração.*art\. 127, § 1º, II/);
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
  assert.deepEqual(declarar({ requisitos: { educacaoFisica: true } }).requisitos, ["educacaoFisica"]);
  assert.throws(() => declarar({ responsavel: " " }), /contador responsável/);
  assert.throws(() => declarar({ fim: "2026-02-30" }), /início e o fim/);
  assert.throws(() => declarar({ fim: "2025-12-31" }), /antes do início/);
  assert.throws(() => declarar({ cClassTrib: "000001" }), /não tem redução/);
  // outra redução: exige a confirmação genérica com o artigo; a declaração de um código não vale para outro
  assert.deepEqual(R.requisitosDe("200028").itens.map((i) => i.id), ["requisitosLegais"]);
  assert.equal(R.direitoReducao(comDireito(NORMAL), "200028", "2026-12-01", R.regimeDaEmpresa(NORMAL, "2026-12")).ok, false);
});

test("7. Benefício fora da vigência: antes do início e depois do fim a nota não sai", () => {
  const emp = comDireito(NORMAL, { inicio: "2026-11-01", fim: "2026-12-15" });
  assert.equal(R.decidirIbsCbs(emp, nota("2026-12-15"), 1).situacao, "ok");
  for (const c of ["2026-10-31", "2026-12-16"]) {
    const d = R.decidirIbsCbs(emp, nota(c), 1);
    assert.equal(d.situacao, "bloquear", c); assert.match(d.mensagens.join(" "), /vale de 01\/11\/2026 a 15\/12\/2026/);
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
  for (const [campo, nome] of [["doc", "CPF ou CNPJ"], ["cMun", "código IBGE"], ["cep", "CEP"], ["logradouro", "logradouro"], ["bairro", "bairro"]]) {
    const d = R.decidirIbsCbs(PURO, nota("2026-12-01", { toma: { ...TOMA, [campo]: "" } }), 1);
    assert.equal(d.situacao, "bloquear", campo); assert.match(d.mensagens.join(" "), new RegExp(`E0239\\)\\. Falta no tomador: ${nome}`), campo);
  }
  assert.equal(R.decidirIbsCbs(PURO, nota("2026-12-01", { toma: undefined }), 1).situacao, "bloquear");
  assert.equal(R.decidirIbsCbs({ ...PURO, cIndOp: "100302" }, nota("2026-12-01", { toma: { doc: TOMA.doc, nome: "X" } }), 1).situacao, "ok");
});

test("NF-e: fora do DAS o grupo IBS/CBS falta (Ato Conjunto 4/2026); Simples puro e MEI seguem", () => {
  assert.match(R.faltaIbsCbsNaNfe(NORMAL, "2026-12-22"), /art\. 1º, I/);
  assert.match(R.faltaIbsCbsNaNfe(HIBRIDO, "2027-01-02"), /regime regular/);
  for (const e of [PURO, MEI, HIBRIDO]) assert.equal(R.faltaIbsCbsNaNfe(e, "2026-12-22"), "");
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
