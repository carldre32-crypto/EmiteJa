// Regras de IBS/CBS na emissão de NFS-e (src/ibscbs-regra.js): cronograma oficial por competência, regime e serviço;
// conferência do grupo preenchido; avisos de Configuração. Funções puras, sem rede.
// Cronograma: Ato Conjunto RFB/CGIBS nº 4/2026, art. 1º, III e § 1º, na redação do Ato Conjunto nº 7/2026.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
let R;
before(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-regra-")), "regra.cjs");
  await build({ stdin: { contents: 'export * from "./src/ibscbs-regra.js"; export { montarDps } from "./src/nfse.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".pem": "text" }, logLevel: "error" });
  R = require(out);
});

const SIMPLES = { cnpj: "11343899000161", crt: 1, cTribNac: "171901", cNBS: "113022100" };   // ME/EPP, serviço contábil
const NORMAL = { ...SIMPLES, crt: 3 };
const MEI = { ...SIMPLES, crt: 4 };
const GRUPO = { cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };
const nota = (comp, extra = {}) => ({ competencia: comp, valor: 1621, descricao: "SERVICOS CONTABEIS", ...extra });
const sit = (emp, d) => R.decidirIbsCbs(emp, d).situacao;

test("Simples, serviço contábil (17.19): facultativo até 31/12/2026, obrigatório a partir de 01/01/2027 (§ 1º, I)", () => {
  assert.equal(sit(SIMPLES, nota("2026-12-02")), "confirmar");        // a nota 10 de teste
  assert.equal(sit(SIMPLES, nota("2026-12-31")), "confirmar");
  assert.equal(sit(SIMPLES, nota("2027-01-01")), "bloquear");
  const d = R.decidirIbsCbs(SIMPLES, nota("2027-01-01"));
  assert.equal(d.obrigatorioDesde, "2027-01-01");
  assert.match(d.mensagens[0], /A partir de 01\/01\/2027 .*obrigatório.*§ 1º, I.*Ato Conjunto/);
  assert.match(R.decidirIbsCbs(SIMPLES, nota("2026-12-02")).mensagens[0], /SEM o grupo IBS\/CBS.*01\/01\/2027.*Nota autorizada não quer dizer imposto em ordem/);
});

test("Simples, subitens 1.03, 1.05, 1.09 e 16.01: só a partir de 01/03/2027 (§ 1º, II)", () => {
  for (const c of ["010301", "010501", "010901", "160101"]) {
    assert.equal(sit({ ...SIMPLES, cTribNac: c }, nota("2027-02-28")), "confirmar", c);
    assert.equal(sit({ ...SIMPLES, cTribNac: c }, nota("2027-03-01")), "bloquear", c);
  }
  // o código da nota vale mais que o da Configuração
  assert.equal(sit(SIMPLES, nota("2027-02-01", { cTribNac: "010501" })), "confirmar");
});

test("Simples, plataforma digital: 01/03/2027 (§ 1º, II); MEI segue o Simples", () => {
  assert.equal(sit({ ...SIMPLES, plataformaDigital: true }, nota("2027-02-15")), "confirmar");
  assert.equal(sit({ ...SIMPLES, plataformaDigital: true }, nota("2027-03-01")), "bloquear");
  assert.equal(sit(MEI, nota("2026-12-15")), "confirmar");
  assert.equal(sit(MEI, nota("2027-01-01")), "bloquear");
  assert.equal(R.categoriaDaEmpresa(MEI), "mei");
});

test("Fora do Simples: cada alínea do inciso III com a sua data (sem regra genérica de só avisar)", () => {
  // d) serviço da lista da LC 116: 01/10/2026
  assert.equal(sit(NORMAL, nota("2026-09-30")), "confirmar");
  assert.equal(sit(NORMAL, nota("2026-10-01")), "bloquear");
  // b) 1.03/1.05/1.09 e c) 16.01: 01/03/2027
  for (const c of ["010301", "010501", "010901", "160101"]) {
    assert.equal(sit({ ...NORMAL, cTribNac: c }, nota("2026-12-15")), "confirmar", c);
    assert.equal(sit({ ...NORMAL, cTribNac: c }, nota("2027-03-01")), "bloquear", c);
  }
  // a) plataforma digital: 01/03/2027
  assert.equal(sit({ ...NORMAL, plataformaDigital: true }, nota("2027-01-15")), "confirmar");
  // e) a h) fora da lista da LC 116 (código de item maior que 40): 01/01/2027
  assert.equal(sit({ ...NORMAL, cTribNac: "990101" }, nota("2026-12-15")), "confirmar");
  assert.equal(sit({ ...NORMAL, cTribNac: "990101" }, nota("2027-01-01")), "bloquear");
});

test("Grupo completo e coerente passa em qualquer data (inclusive antes da obrigação)", () => {
  assert.equal(sit({ ...SIMPLES, ...GRUPO }, nota("2026-12-01")), "ok");
  assert.equal(sit({ ...SIMPLES, ...GRUPO }, nota("2027-01-01")), "ok");
  assert.equal(sit({ ...NORMAL, ...GRUPO }, nota("2026-10-01")), "ok");
  // sem cIndOp não é dado por válido sozinho: pede confirmação daquela nota (o XSD 1.02 aceita o grupo sem ele)
  const s1 = R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: "" }, nota("2027-01-01"));
  assert.equal(s1.situacao, "confirmar"); assert.deepEqual(s1.pendencias, ["sem-cindop"]);
  assert.match(s1.mensagens[0], /sem o indicador da operação \(cIndOp\)/);
});

test("Grupo preenchido voluntariamente é conferido por inteiro: CST x cClassTrib, uso em NFS-e, NBS, cIndOp, competência", () => {
  const msgs = (emp, d) => R.decidirIbsCbs(emp, d).mensagens.join(" | ");
  const casos = [
    [{ ...SIMPLES, ...GRUPO, cstIbsCbs: "000" }, nota("2026-12-01"), /pertence ao CST 200, mas a nota está com CST 000/],
    [{ ...SIMPLES, ...GRUPO, cClassTrib: "999999" }, nota("2026-12-01"), /cClassTrib 999999 não existe/],
    [{ ...SIMPLES, ...GRUPO, cstIbsCbs: "999" }, nota("2026-12-01"), /CST 999 não existe/],
    [{ ...SIMPLES, ...GRUPO, cNBS: "" }, nota("2026-12-01"), /NBS .*obrigatório.*E0322/],
    [{ ...SIMPLES, ...GRUPO, cClassTrib: "000001", cstIbsCbs: "000" }, nota("2026-12-01"), /NBS 113022100 só admite cClassTrib 200052; a nota está com 000001/],
    [{ ...SIMPLES, ...GRUPO, cNBS: "999999999" }, nota("2026-12-01"), /NBS 999999999 não está na tabela oficial/],
    [{ ...SIMPLES, ...GRUPO, cIndOp: "10030" }, nota("2026-12-01"), /cIndOp\) precisa ter 6 dígitos/],
    [{ ...SIMPLES, ...GRUPO }, nota("2025-12-01"), /a partir de 01\/2026.*E0850/],
  ];
  for (const [emp, d, re] of casos) {
    assert.equal(sit(emp, d), "bloquear", String(re));
    assert.match(msgs(emp, d), re);
  }
  // cClassTrib que não é de NFS-e
  const naoNfse = Object.entries(JSON.parse(fs.readFileSync(path.join(RAIZ, "src/lc214-dados.json"), "utf8")).classTrib).find(([, v]) => v.nfse === false);
  assert.ok(naoNfse, "a tabela tem cClassTrib que não é de NFS-e");
  assert.match(msgs({ ...SIMPLES, cstIbsCbs: naoNfse[1].cst, cClassTrib: naoNfse[0] }, nota("2026-12-01")), /não pode ser usado em NFS-e/);
});

test("Preenchido pela metade (na Configuração ou na nota) nunca segue, nem em 2026", () => {
  assert.equal(sit({ ...SIMPLES, cstIbsCbs: "200" }, nota("2026-12-01")), "bloquear");
  assert.equal(sit({ ...SIMPLES, cClassTrib: "200052" }, nota("2026-12-01")), "bloquear");
  assert.equal(sit({ ...SIMPLES, cIndOp: "100301" }, nota("2026-12-01")), "bloquear");
  assert.equal(sit(SIMPLES, nota("2026-12-01", { ibsCbs: { cst: "200", cClassTrib: "" } })), "bloquear");
  assert.match(R.decidirIbsCbs({ ...SIMPLES, cstIbsCbs: "200" }, nota("2026-12-01")).mensagens[0], /pela metade na Configuração/);
});

test("Classificação da própria nota (substituição) vale mais que a da Configuração, e é conferida igual", () => {
  assert.equal(sit(SIMPLES, nota("2027-01-10", { ibsCbs: { cst: "200", cClassTrib: "200052", cIndOp: "100301" } })), "ok");
  assert.equal(sit({ ...SIMPLES, ...GRUPO }, nota("2027-01-10", { ibsCbs: { cst: "000", cClassTrib: "000001" } })), "bloquear");
});

test("Nada é alterado: Configuração e dados da nota saem iguais", () => {
  const emp = { ...SIMPLES, ...GRUPO }, d = nota("2027-01-10", { ibsCbs: { cst: "200", cClassTrib: "200052" } });
  const e0 = JSON.stringify(emp), d0 = JSON.stringify(d);
  R.decidirIbsCbs(emp, d); R.avisosConfiguracao(emp, "2027-01-10");
  assert.equal(JSON.stringify(emp), e0); assert.equal(JSON.stringify(d), d0);
});

test("Avisos de Configuração: só o que se aplica; IBS/CBS vira bloqueio quando a data chega", () => {
  const semCodigo = R.avisosConfiguracao({ cnpj: "11343899000161", crt: 1 }, "2027-06-01");
  assert.deepEqual(semCodigo.filter((x) => x.nivel === "bloqueio"), []);   // sem código não decide sozinho; decide em cada nota
  assert.match(semCodigo.find((x) => x.campo === "ibsCbs").texto, /decidida em cada nota.*sem código válido não sai/);
  const vazia = { cnpj: "11343899000161", crt: 1, cTribNac: "171901" };
  const a = R.avisosConfiguracao(vazia, "2026-12-16");
  assert.deepEqual(a.map((x) => `${x.nivel}:${x.campo}`), ["aviso:fone", "aviso:email", "aviso:cTribMun", "aviso:ibsCbs"]);
  assert.match(a.at(-1).texto, /até 01\/01\/2027 a nota pode sair sem o grupo, com confirmação/);
  const b = R.avisosConfiguracao(vazia, "2027-01-02");
  assert.deepEqual(b.filter((x) => x.nivel === "bloqueio").map((x) => x.campo), ["ibsCbs"]);
  // completa: nenhum aviso; nada de NF-e (CFOP, CSOSN...) nem de retenção aparece
  const completa = { ...SIMPLES, ...GRUPO, fone: "9132428603", email: "x@y.com", cTribMun: "001" };
  assert.deepEqual(R.avisosConfiguracao(completa, "2027-01-02"), []);
  assert.ok(!a.some((x) => /cfop|csosn|reten/i.test(x.campo + x.texto)));
  // sem cIndOp: aviso (cada nota pede confirmação)
  assert.deepEqual(R.avisosConfiguracao({ ...completa, cIndOp: "" }, "2027-01-02").map((x) => `${x.nivel}:${x.campo}`), ["aviso:cIndOp"]);
  // grupo com erro: bloqueio
  assert.equal(R.avisosConfiguracao({ ...completa, cstIbsCbs: "000" }, "2026-12-16")[0].nivel, "bloqueio");
});

test("Subitem da LC 116 a partir do código nacional", () => {
  assert.equal(R.subitemLc116("171901"), "17.19");
  assert.equal(R.subitemLc116("010501"), "1.05");
  assert.equal(R.subitemLc116("1719"), "");
});

test("Código de serviço ausente, inválido ou desconhecido: obrigatoriedade indeterminada, nada decidido sozinho", () => {
  for (const c of ["", "17190", "1719011", "17A901", "001901", "170001", "171900", "451901", "000000", " "]) {
    const d = R.decidirIbsCbs({ ...SIMPLES, cTribNac: "" }, nota("2026-12-02", { cTribNac: c }));
    assert.equal(d.situacao, "bloquear", JSON.stringify(c));
    assert.equal(d.obrigatorioDesde, null, JSON.stringify(c));
    assert.match(d.mensagens[0], /Não dá para saber se o IBS\/CBS é obrigatório/, JSON.stringify(c));
    assert.equal(R.inicioObrigatoriedade({ categoria: "simples", cTribNac: c }).desde, null);
  }
  assert.match(R.decidirIbsCbs({ ...SIMPLES, cTribNac: "" }, nota("2026-12-02")).mensagens[0], /sem código de tributação nacional/);
  // item 99 (sem ISSQN e ICMS) é válido: alíneas e a h
  assert.equal(R.inicioObrigatoriedade({ categoria: "normal", cTribNac: "990101" }).desde, "2027-01-01");
  // com grupo completo e conferido a nota sai: a obrigatoriedade não muda nada quando o grupo já vai
  assert.equal(sit({ ...SIMPLES, ...GRUPO, cTribNac: "" }, nota("2026-12-02", { cTribNac: "451901" })), "ok");
});

test("cIndOp: 6 dígitos (XSD 1.02, TSRTCCodIndOp [0-9]{6}); ausente pede confirmação; formato errado bloqueia", () => {
  for (const c of ["10030", "1003011"]) {
    const d = R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: c }, nota("2026-12-02"));
    assert.equal(d.situacao, "bloquear", c); assert.match(d.mensagens.join(" "), /cIndOp\) precisa ter 6 dígitos/);
  }
  // letras não são tiradas em silêncio ("10030A1" não vira 100301), nem no CST/cClassTrib
  for (const [k, v] of [["cIndOp", "10030A1"], ["cIndOp", "100.301"], ["cstIbsCbs", "2O0"], ["cClassTrib", "200-052"]]) {
    const d = R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, [k]: v }, nota("2026-12-02"));
    assert.equal(d.situacao, "bloquear", v); assert.match(d.mensagens[0], /caracteres que não são números/, v);
  }
  assert.equal(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO }, nota("2026-12-02")).situacao, "ok");
  assert.deepEqual(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: undefined }, nota("2026-12-02")).pendencias, ["sem-cindop"]);
  assert.match(R.TABELAS.leiaute, /cIndOp opcionais no esquema/);
});

test("Classificação da nota x Configuração: a da nota nunca é trocada em silêncio", () => {
  const COMPLETA = { cst: "200", cClassTrib: "200052", cIndOp: "100301" };
  const casos = [
    // [nome, empresa, ibsCbs da nota, situação esperada, origem]
    ["nota sem classificação (null): vale a da Configuração", { ...SIMPLES, ...GRUPO }, null, "ok", "empresa"],
    ["nota com classificação vazia e Configuração completa: bloqueia", { ...SIMPLES, ...GRUPO }, { cst: "", cClassTrib: "" }, "bloquear", "nota"],
    ["nota {} e Configuração completa: bloqueia", { ...SIMPLES, ...GRUPO }, {}, "bloquear", "nota"],
    ["nota incompleta e Configuração completa: bloqueia, não completa com a Configuração", { ...SIMPLES, ...GRUPO }, { cst: "200" }, "bloquear", "nota"],
    ["nota só com cIndOp: bloqueia", { ...SIMPLES, ...GRUPO }, { cIndOp: "100301" }, "bloquear", "nota"],
    ["nota completa igual à Configuração", { ...SIMPLES, ...GRUPO }, COMPLETA, "ok", "nota"],
    ["nota completa diferente da Configuração: vale a da nota, marcada", { ...SIMPLES, ...GRUPO, cIndOp: "" }, COMPLETA, "ok", "nota"],
    ["nota completa e Configuração vazia", SIMPLES, COMPLETA, "ok", "nota"],
    ["nota completa e Configuração pela metade: vale a nota", { ...SIMPLES, cstIbsCbs: "200" }, COMPLETA, "ok", "nota"],
    ["nota com erro e Configuração certa: bloqueia (não troca)", { ...SIMPLES, ...GRUPO }, { cst: "000", cClassTrib: "200052", cIndOp: "100301" }, "bloquear", "nota"],
    ["nota vazia e Configuração vazia, 2026: confirmação", SIMPLES, {}, "confirmar", "nota"],
  ];
  for (const [nome, emp, ib, esperado, origem] of casos) {
    const d = nota("2026-12-02", ib === null ? {} : { ibsCbs: ib });
    const r = R.decidirIbsCbs(emp, d);
    assert.equal(r.situacao, esperado, nome); assert.equal(r.origem, origem, nome);
    // a DPS leva exatamente a classificação decidida (montarDps e a regra usam a mesma fonte)
    const rt = R.classificacaoEnviada(emp, d);
    const { xml } = R.montarDps({ ...emp }, { ...d, toma: { doc: "44641193000135", nome: "X" } }, { tpAmb: 2, serie: 1, nDPS: 1 });
    if (rt) assert.match(xml, new RegExp(`<CST>${rt.cst}</CST><cClassTrib>${rt.cClassTrib}</cClassTrib>`), nome);
    else assert.doesNotMatch(xml, /<IBSCBS>/, nome);
  }
  assert.equal(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: "" }, nota("2026-12-02", { ibsCbs: COMPLETA })).divergeDaConfiguracao, true);
  assert.equal(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO }, nota("2026-12-02", { ibsCbs: COMPLETA })).divergeDaConfiguracao, false);
  assert.match(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO }, nota("2026-12-02", { ibsCbs: { cst: "200" } })).mensagens[0], /nesta nota \(a classificação da nota não é trocada/);
  assert.match(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO }, nota("2026-12-02", { ibsCbs: {} })).mensagens[0], /O EmiteJá não escolhe entre as duas/);
});

test("Confirmação vale só para aquela nota, com aqueles dados", () => {
  const d = nota("2026-12-02", { toma: { doc: "44641193000135", nome: "A" } });
  const k = R.chaveConfirmacao(SIMPLES, d, 2);
  assert.match(k, /^[0-9a-f]{32}$/);
  assert.equal(R.chaveConfirmacao(SIMPLES, JSON.parse(JSON.stringify(d)), 2), k);                       // mesmos dados
  assert.equal(R.chaveConfirmacao(SIMPLES, Object.fromEntries(Object.entries(d).reverse()), 2), k);     // ordem não importa
  const mudou = [
    R.chaveConfirmacao(SIMPLES, { ...d, valor: 1622 }, 2),
    R.chaveConfirmacao(SIMPLES, { ...d, competencia: "2026-12-03" }, 2),
    R.chaveConfirmacao(SIMPLES, { ...d, toma: { ...d.toma, nome: "B" } }, 2),
    R.chaveConfirmacao(SIMPLES, { ...d, cTribNac: "010501" }, 2),
    R.chaveConfirmacao({ ...SIMPLES, cstIbsCbs: "200" }, d, 2),
    R.chaveConfirmacao({ ...SIMPLES, crt: 3 }, d, 2),
    R.chaveConfirmacao({ ...SIMPLES, plataformaDigital: true }, d, 2),
    R.chaveConfirmacao({ ...SIMPLES, cnpj: "00000000000191" }, d, 2),
    R.chaveConfirmacao(SIMPLES, d, 1),
  ];
  assert.equal(new Set([k, ...mudou]).size, mudou.length + 1);
});

test("Tabelas oficiais: versão e origem documentadas", () => {
  assert.match(R.TABELAS.cstECClassTrib, /IT 2025\.002 v1\.60/);
  assert.match(R.TABELAS.nbs, /Calculadora .* V0059/);
  assert.match(R.TABELAS.geradoEm, /^\d{4}-\d{2}-\d{2}$/);
});
