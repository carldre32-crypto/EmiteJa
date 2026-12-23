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
  await build({ stdin: { contents: 'export * from "./src/ibscbs-regra.js"; export { montarDps } from "./src/nfse.js"; export * from "./src/nbs-correlacao.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".pem": "text" }, logLevel: "error" });
  R = require(out);
});

const SIMPLES = { cnpj: "11343899000161", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100" };   // ME/EPP, serviço contábil
const NORMAL = { ...SIMPLES, crt: 3, regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0" };
const MEI = { ...SIMPLES, crt: 4 };
const GRUPO = { cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };
const TOMA = { doc: "44641193000135", nome: "X", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO", cMun: "1501402" }; // 100301 exige endereço (E0239)
const nota = (comp, extra = {}) => ({ competencia: comp, retencao: 1, valor: 1621, descricao: "SERVICOS CONTABEIS", toma: TOMA, ...extra });
const REQ_200052 = ["profissaoListada", "sociosHabilitados", "semSocioPj", "naoSociaDePj", "semOutraAtividade", "prestadoPelosSocios"].map((id) => ({ id, texto: id }));
const DECLARADO = { beneficios: [{ cClassTrib: "200052", responsavel: "Contador", requisitos: REQ_200052, inicio: "2026-01-01", fim: "2027-12-31", em: new Date().toISOString() }] };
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
    assert.equal(sit({ ...SIMPLES, cNBS: "", cTribNac: c }, nota("2027-02-28")), "confirmar", c);
    assert.equal(sit({ ...SIMPLES, cNBS: "", cTribNac: c }, nota("2027-03-01")), "bloquear", c);
  }
  // o código da nota vale mais que o da Configuração
  assert.equal(sit(SIMPLES, nota("2027-02-01", { cTribNac: "010501", cNBS: "111032100" })), "confirmar");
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
    assert.equal(sit({ ...NORMAL, cNBS: "", cTribNac: c }, nota("2026-12-15")), "confirmar", c);
    assert.equal(sit({ ...NORMAL, cNBS: "", cTribNac: c }, nota("2027-03-01")), "bloquear", c);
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
  assert.equal(sit({ ...NORMAL, ...GRUPO, ...DECLARADO }, nota("2026-10-01")), "ok");
  // sem cIndOp com cClassTrib tributado (200052): bloqueia, o governo recusaria (Anexo I 1.02, E0860)
  const s1 = R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: "" }, nota("2027-01-01"));
  assert.equal(s1.situacao, "bloquear"); assert.match(s1.mensagens[0], /cIndOp\) é obrigatório \(regra E0860/);
});

test("Grupo preenchido voluntariamente é conferido por inteiro: CST x cClassTrib, uso em NFS-e, NBS, cIndOp, competência", () => {
  const msgs = (emp, d) => R.decidirIbsCbs(emp, d).mensagens.join(" | ");
  const casos = [
    [{ ...SIMPLES, ...GRUPO, cstIbsCbs: "000" }, nota("2026-12-01"), /pertence ao CST 200, mas a nota está com CST 000/],
    [{ ...SIMPLES, ...GRUPO, cClassTrib: "999999" }, nota("2026-12-01"), /cClassTrib 999999 não existe/],
    [{ ...SIMPLES, ...GRUPO, cstIbsCbs: "999" }, nota("2026-12-01"), /CST 999 não existe/],
    [{ ...SIMPLES, ...GRUPO, cNBS: "" }, nota("2026-12-01"), /NBS .*obrigatório.*E0322/],
    [{ ...SIMPLES, ...GRUPO, cClassTrib: "200028" }, nota("2026-12-01"), /Anexo VIII v1\.02\), o NBS 113022100 só admite cClassTrib 200052; a nota está com 200028/],
    [{ ...SIMPLES, ...GRUPO, cNBS: "999999999" }, nota("2026-12-01"), /NBS 999999999 não está no Anexo VIII nem na tabela da Calculadora/],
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
  assert.equal(sit({ ...SIMPLES, ...GRUPO }, nota("2027-01-10", { ibsCbs: { cst: "200", cClassTrib: "200028", cIndOp: "100301" } })), "bloquear");
  // 000001 não está na correlação oficial (Anexo VIII v1.02) do NBS da contabilidade: bloqueia, mesmo vindo da nota
  assert.equal(sit({ ...SIMPLES, ...GRUPO }, nota("2027-01-10", { ibsCbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301" } })), "bloquear");
});

test("Nada é alterado: Configuração e dados da nota saem iguais", () => {
  const emp = { ...SIMPLES, ...GRUPO }, d = nota("2027-01-10", { ibsCbs: { cst: "200", cClassTrib: "200052" } });
  const e0 = JSON.stringify(emp), d0 = JSON.stringify(d);
  R.decidirIbsCbs(emp, d); R.avisosConfiguracao(emp, "2027-01-10");
  assert.equal(JSON.stringify(emp), e0); assert.equal(JSON.stringify(d), d0);
});

test("Avisos de Configuração: só o que se aplica; IBS/CBS vira bloqueio quando a data chega", () => {
  const semCodigo = R.avisosConfiguracao({ cnpj: "11343899000161", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0" }, "2027-06-01");
  assert.deepEqual(semCodigo.filter((x) => x.nivel === "bloqueio"), []);   // sem código não decide sozinho; decide em cada nota
  assert.match(semCodigo.find((x) => x.campo === "ibsCbs").texto, /decidida em cada nota.*sem código válido não sai/);
  const vazia = { cnpj: "11343899000161", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901" };
  const a = R.avisosConfiguracao(vazia, "2026-12-16");
  assert.deepEqual(a.map((x) => `${x.nivel}:${x.campo}`), ["aviso:fone", "aviso:email", "aviso:cTribMun", "aviso:ibsCbs"]);
  assert.match(a.at(-1).texto, /até 01\/01\/2027 a nota pode sair sem o grupo, com confirmação/);
  const b = R.avisosConfiguracao(vazia, "2027-01-02");
  assert.deepEqual(b.filter((x) => x.nivel === "bloqueio").map((x) => x.campo), ["ibsCbs"]);
  // completa: nenhum aviso; nada de NF-e (CFOP, CSOSN...) nem de retenção aparece
  const completa = { ...SIMPLES, ...GRUPO, fone: "9132428603", email: "x@y.com", cTribMun: "001" };
  assert.deepEqual(R.avisosConfiguracao(completa, "2027-01-02"), []);
  assert.ok(!a.some((x) => /cfop|csosn|reten/i.test(x.campo + x.texto)));
  // sem cIndOp com cClassTrib tributado: bloqueio (E0860)
  assert.deepEqual(R.avisosConfiguracao({ ...completa, cIndOp: "" }, "2027-01-02").map((x) => `${x.nivel}:${x.campo}`), ["bloqueio:ibsCbs"]);
  // grupo com erro: bloqueio
  assert.equal(R.avisosConfiguracao({ ...completa, cstIbsCbs: "000" }, "2026-12-16")[0].nivel, "bloqueio");
});

test("Subitem da LC 116 a partir do código nacional", () => {
  assert.equal(R.subitemLc116("171901"), "17.19");
  assert.equal(R.subitemLc116("010501"), "1.05");
  assert.equal(R.subitemLc116("1719"), "");
});

test("Código de serviço ausente, inválido ou desconhecido: obrigatoriedade indeterminada, nada decidido sozinho", () => {
  for (const c of ["", "17190", "1719011", "17A901", "001901", "170001", "171900", "451901", "000000", " ", "171999", "171902", "990201"]) {
    const d = R.decidirIbsCbs({ ...SIMPLES, cTribNac: "" }, nota("2026-12-02", { cTribNac: c }));
    assert.equal(d.situacao, "bloquear", JSON.stringify(c));
    assert.equal(d.obrigatorioDesde, null, JSON.stringify(c));
    assert.match(d.mensagens[0], /Não dá para saber se o IBS\/CBS é obrigatório/, JSON.stringify(c));
    assert.equal(R.inicioObrigatoriedade({ categoria: "simples", cTribNac: c }).desde, null);
  }
  assert.match(R.decidirIbsCbs({ ...SIMPLES, cTribNac: "" }, nota("2026-12-02")).mensagens[0], /sem código de tributação nacional/);
  // subitem que não existe dentro de um item válido: agora recusado pelo Anexo B, antes de ir ao governo
  assert.match(R.decidirIbsCbs({ ...SIMPLES, cTribNac: "" }, nota("2026-12-02", { cTribNac: "171999" })).mensagens[0], /não existe na lista nacional de serviços \(Anexo B v1\.01/);
  // item 99 (sem ISSQN e ICMS) é válido: alíneas e a h
  assert.equal(R.inicioObrigatoriedade({ categoria: "normal", cTribNac: "990101" }).desde, "2027-01-01");
  // com grupo completo e conferido a nota sai: a obrigatoriedade não muda nada quando o grupo já vai
  assert.equal(sit({ ...SIMPLES, ...GRUPO, cTribNac: "" }, nota("2026-12-02", { cTribNac: "451901" })), "ok");
});

test("cIndOp: 6 dígitos (XSD 1.02); obrigatório se o cClassTrib é tributado (E0860), proibido se não (E0859); formato errado bloqueia", () => {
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
  assert.equal(R.decidirIbsCbs({ ...SIMPLES, ...GRUPO, cIndOp: undefined }, nota("2026-12-02")).situacao, "bloquear");
  // cClassTrib sem tributação (820007, que o Anexo VIII relaciona ao NBS 109058000): cIndOp não pode ir; sem ele, passa
  const naoTrib = { ...SIMPLES, cstIbsCbs: "820", cClassTrib: "820007", cNBS: "109058000", cTribNac: "150601" };
  const comInd = R.decidirIbsCbs({ ...naoTrib, cIndOp: "100301" }, nota("2026-12-02"));
  assert.equal(comInd.situacao, "bloquear"); assert.match(comInd.mensagens.join(" "), /não pode ir na nota \(regra E0859/);
  assert.equal(R.decidirIbsCbs(naoTrib, nota("2026-12-02")).situacao, "ok");
  assert.match(R.TABELAS.leiaute, /cIndOp opcionais no esquema.*E0860.*E0859/);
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
    const { xml } = R.montarDps({ ...emp }, d, { tpAmb: 2, serie: 1, nDPS: 1 });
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
    R.chaveConfirmacao(SIMPLES, { ...d, retencao: 1, valor: 1622 }, 2),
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

test("Tabelas oficiais: versão e origem documentadas, sem dizer que a V0074 é a IT v1.71", () => {
  assert.match(R.TABELAS.cstECClassTrib, /IT 2025\.002 v1\.60.*v1\.71.*não foi conferido/);
  assert.match(R.TABELAS.calculadora, /Calculadora de Tributos da RFB V0074 \(26\/11\/2026\)/);
  assert.match(R.TABELAS.nbs, /Anexo VIII v1\.02 .*26\/10\/2026 \(sha256 12cc80bc…\).*alternativa/);
  assert.match(R.TABELAS.cIndOp, /Anexo I v1\.02 .*10\/12\/2026 \(sha256 8cfdca67…\).*Anexo VII v1\.03.*Anexo C v1\.01/);
  assert.match(R.TABELAS.geradoEm, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(R.TABELAS.anexoB, /Anexo B v1\.01 .* 22\/01\/2026 \(sha256 e74b0be8…\)/);
});

// ---------- Correções da auditoria de 17/12/2026 ----------
const ANEXO_VIII = JSON.parse(fs.readFileSync(path.join(RAIZ, "src/anexo-viii.json"), "utf8"));
const CINDOP = JSON.parse(fs.readFileSync(path.join(RAIZ, "src/cindop.json"), "utf8"));
const LC214 = JSON.parse(fs.readFileSync(path.join(RAIZ, "src/lc214-dados.json"), "utf8"));
const comNbs = (cNBS, cst, cClassTrib, cIndOp = "100301") => ({ ...SIMPLES, cNBS, cstIbsCbs: cst, cClassTrib, cIndOp });

test("NBS x cClassTrib pelo Anexo VIII v1.02: só o que o anexo relaciona ao NBS, sem classificações gerais", () => {
  assert.equal(ANEXO_VIII.fonte.sha256, "12cc80bc92687856b47e961b98cdbaa3f8cae568c099b3ef71994e73482ac7d0");
  assert.equal(Object.keys(ANEXO_VIII.nbs).length, 731);
  // contabilidade: 113022100 só admite 200052
  assert.deepEqual(ANEXO_VIII.nbs["113022100"], { cClassTrib: ["200052"], indop: ["100301"] });
  const errado = R.decidirIbsCbs(comNbs("113022100", "000", "000001"), nota("2026-12-02"));
  assert.equal(errado.situacao, "bloquear"); assert.match(errado.mensagens.join(" "), /NBS 113022100 só admite cClassTrib 200052; a nota está com 000001/);
  assert.equal(sit(comNbs("113022100", "200", "200052"), nota("2026-12-02")), "ok");
  // 109058000: só 200052 e 820007 (versão 1.02), cada um no seu item; 000001, que a Calculadora aceitaria, não
  assert.deepEqual(ANEXO_VIII.nbs["109058000"].cClassTrib, ["200052", "820007"]);
  assert.equal(sit({ ...comNbs("109058000", "200", "200052"), cTribNac: "172001" }, nota("2026-12-02")), "ok");
  assert.equal(sit({ ...comNbs("109058000", "820", "820007", ""), cTribNac: "172001" }, nota("2026-12-02")), "bloquear");
  assert.equal(sit({ ...comNbs("109058000", "820", "820007", ""), cTribNac: "150601" }, nota("2026-12-02")), "ok");
  assert.equal(sit(comNbs("109058000", "000", "000001"), nota("2026-12-02")), "bloquear");
  assert.equal(sit(comNbs("109058000", "200", "200028"), nota("2026-12-02")), "bloquear");
  // a tabela antiga e a união com "gerais" não existem mais
  assert.equal(LC214.nbs, undefined); assert.equal(LC214.nbsGerais, undefined);
  assert.deepEqual(R.classTribDoNbs("113022100"), { fonte: "anexo-viii", lista: ["200052"], indop: ["100301"] });
});

test("NBS fora do Anexo VIII: validador da Calculadora como alternativa, com aviso explícito", () => {
  const n = "102020000";
  assert.equal(ANEXO_VIII.nbs[n], undefined);
  assert.equal(R.classTribDoNbs(n).fonte, "calculadora");
  assert.ok(R.classTribDoNbs(n).lista.includes("000001"));
  const d = R.decidirIbsCbs(comNbs(n, "000", "000001"), nota("2026-12-02"));
  assert.equal(d.situacao, "ok");
  assert.match(d.avisos.join(" "), /NBS 102020000 não tem correlação no Anexo VIII v1\.02; .*só no validador da Calculadora/);
  const fora = R.decidirIbsCbs(comNbs(n, "200", "200028"), nota("2026-12-02"));
  assert.equal(fora.situacao, "bloquear"); assert.match(fora.mensagens.join(" "), /não está no Anexo VIII, e o validador da Calculadora .* não admite o cClassTrib 200028/);
});

test("gTribRegular: 550016 e 550022 bloqueiam (E0965/E1584), sem confirmação que libere; os demais seguem", () => {
  for (const c of ["550016", "550022"]) {
    assert.equal(LC214.classTrib[c].exigeGrupoTributacaoRegular, true, c);
    const d = R.decidirIbsCbs(comNbs("113022100", "550", c), nota("2026-12-02"));
    assert.equal(d.situacao, "bloquear", c);
    assert.match(d.mensagens.join(" "), new RegExp(`cClassTrib ${c} exige o grupo de tributação regular \\(gTribRegular, regras E0965/E1584`), c);
    assert.ok(!d.pendencias.length, c);     // nada a confirmar: bloqueio
  }
  assert.deepEqual(Object.keys(LC214.classTrib).filter((k) => LC214.classTrib[k].exigeGrupoTributacaoRegular === true), ["550016", "550022"]);
  assert.equal(sit(comNbs("113022100", "200", "200052"), nota("2026-12-02")), "ok");
});

test("cIndOp: o Emissor Nacional usa a lista do Anexo VII (E0901 apurado em 17/12/2026); divergência com o Anexo I só passa com confirmação no teste", () => {
  assert.equal(CINDOP.fonte.principal.sha256, "8cfdca673129cba16ec570a6cc87a13251b367f14947f7e6c11e6f82ca068f6a");
  assert.match(CINDOP.fonte.principal.periodoAtual, /01\/01\/2026 até DD\/MM\/AAAA/);       // data de corte não publicada
  assert.match(CINDOP.fonte.principal.periodoFuturo, /partir de DD\/MM\/AAAA/);
  const ind = (c, tpAmb) => R.decidirIbsCbs(comNbs("113022100", "200", "200052", c), nota("2026-12-02"), tpAmb);
  // inexistente nas duas tabelas
  let d = ind("999999");
  assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens.join(" "), /cIndOp\) 999999 não existe .*E0901/);
  // vale no Anexo I mas não está no Anexo VII: a Produção Restrita recusou o 030103 com E0901 -> bloqueia nos dois ambientes
  for (const c of ["030103", "030104", "050103", "050104", "080101"]) for (const t of [1, 2]) {
    d = ind(c, t);
    assert.equal(d.situacao, "bloquear", c); assert.match(d.mensagens.join(" "), /não está na lista de NFS-e do Anexo VII v1\.03.*030103.*E0901/);
  }
  // no Anexo VII e "não vale" no Anexo I: produção bloqueia; teste pede confirmação para apurar
  const ind2 = (c, tpAmb) => R.decidirIbsCbs({ ...comNbs("124069000", "000", "000001", c), cTribNac: "071001" }, nota("2026-12-02"), tpAmb); // limpeza (item 07.10)
  d = ind2("020202", 1);
  assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens.join(" "), /não vale no período atual pelo Anexo I v1\.02.*em produção/);
  assert.equal(ind2("020202").situacao, "bloquear");                         // sem ambiente: regra de produção
  d = ind2("020202", 2);
  assert.equal(d.situacao, "confirmar"); assert.deepEqual(d.pendencias, ["cindop-divergente", "sem-imovel"]); assert.match(d.mensagens.join(" "), /ambiente de teste.*E0932/);
  // só no Anexo VII: confirmação da nota, não bloqueio
  d = ind("020102", 1);
  assert.equal(d.situacao, "confirmar"); assert.deepEqual(d.pendencias, ["cindop-divergente"]);
  // nas duas e deixa de valer numa data ainda não publicada: passa com aviso
  d = ind("050201", 1);
  assert.equal(d.situacao, "ok"); assert.match(d.avisos.join(" "), /deixa de valer .*DD\/MM\/AAAA/);
  // diferente do INDOP que o Anexo VIII relaciona ao NBS: aviso
  d = ind("100302", 1);
  assert.equal(d.situacao, "ok"); assert.match(d.avisos.join(" "), /Anexo VIII v1\.02 relaciona ao NBS 113022100 o cIndOp 100301/);
  // o certo para a contabilidade: nenhum aviso
  d = ind("100301", 1);
  assert.equal(d.situacao, "ok"); assert.deepEqual(d.avisos, []);
  // E0859/E0860 continuam
  assert.match(ind("").mensagens.join(" "), /E0860/);
});

test("NBS fora do Anexo B (E0316): 104022900, 104032900 e 109044000 bloqueiam, com ou sem grupo IBS/CBS", () => {
  for (const n of ["104022900", "104032900", "109044000"]) {
    assert.equal(R.nbsNoAnexoB(n), false, n);
    for (const emp of [comNbs(n, "000", "000001"), { ...SIMPLES, cNBS: n }]) {
      const d = R.decidirIbsCbs(emp, nota("2026-12-02"));
      assert.equal(d.situacao, "bloquear", n); assert.match(d.mensagens.join(" "), new RegExp(`NBS ${n} não existe na lista NBS do Anexo B v1\\.01.*E0316`), n);
    }
  }
  assert.equal(R.nbsNoAnexoB("113022100"), true);
});

test("Nomes da V0074 e fundamento pendente: nada de artigo inventado", () => {
  const ct = LC214.classTrib;
  assert.equal(ct["410036"].nome, "Descontos financeiros em nota fatura");
  for (const k of Object.keys(ct)) assert.equal(ct[k].nome, ct[k].descricao, k);
  const pend = Object.keys(ct).filter((k) => ct[k].fundamentoPendente).sort();
  assert.deepEqual(pend, ["000006", "200053", "200055", "200056", "400003", "400004", "410003", "410026", "410036", "550006", "550007", "550026", "550027", "550028", "550029", "820009"]);
  for (const k of ["000006", "200055", "200056"]) assert.equal(ct[k].lc214, "LC 214/2025", k);
});

test("Origem de cada campo fiscal: códigos campo a campo, IBS/CBS o grupo inteiro; divergência da Configuração registrada", () => {
  const emp = { ...SIMPLES, ...GRUPO, cTribMun: "001" };
  // nota sem nada próprio: tudo da Configuração
  let o = R.origemDosCampos(emp, {});
  assert.deepEqual(o.cNBS, { valor: "113022100", origem: "configuracao" });
  assert.deepEqual(o.cClassTrib, { valor: "200052", origem: "configuracao" });
  // NBS próprio da nota (cópia): vale o da nota, com o da Configuração ao lado; o resto continua da Configuração
  o = R.origemDosCampos(emp, { cNBS: "109058000" });
  assert.deepEqual(o.cNBS, { valor: "109058000", origem: "nota", configuracao: "113022100" });
  assert.deepEqual(o.cTribMun, { valor: "001", origem: "configuracao" });
  // classificação própria da nota: vale inteira, nunca completada pela Configuração (cIndOp vazio fica vazio)
  o = R.origemDosCampos(emp, { ibsCbs: { cst: "000", cClassTrib: "000001" } });
  assert.deepEqual(o.cClassTrib, { valor: "000001", origem: "nota", configuracao: "200052" });
  assert.deepEqual(o.cIndOp, { valor: "", origem: "nota", configuracao: "100301" });
  // nada nos dois lugares
  o = R.origemDosCampos({ cnpj: "11343899000161" }, {});
  assert.equal(o.cNBS.origem, "vazio"); assert.equal(o.cst.origem, "vazio");
});

test("Origem fiscal acompanha a DPS enviada: campo retirado no reenvio fica vazio, com o valor de antes e o motivo", () => {
  const emp = { ...SIMPLES, ...GRUPO, cTribMun: "001" };
  const antes = R.origemDosCampos(emp, {});
  const xml = `<DPS><infDPS><dhEmi>x</dhEmi><cServ><cTribNac>171901</cTribNac><cNBS>113022100</cNBS></cServ><tribFed><piscofins><CST>00</CST></piscofins></tribFed>` +
    `<IBSCBS><cIndOp>100301</cIndOp><valores><trib><CST>200</CST><cClassTrib>200052</cClassTrib></trib></valores></IBSCBS></infDPS></DPS>`;
  const tent = [{ n: 1, retirado: null }, { n: 2, retirado: "cTribMun", motivoReenvio: "recusado (E0314); reenvio sem ele." }];
  const o = R.origemConformeDps(antes, xml, tent);
  assert.deepEqual(o.cTribMun, { valor: "", origem: "vazio", retirado: { valor: "001", origem: "configuracao", motivo: "recusado (E0314); reenvio sem ele." } });
  // o resto não muda (o CST do PIS/COFINS fora do grupo IBSCBS não confunde)
  for (const k of ["cTribNac", "cNBS", "cst", "cClassTrib", "cIndOp"]) assert.deepEqual(o[k], antes[k], k);
  // nada retirado: igual ao de antes
  assert.deepEqual(R.origemConformeDps(antes, xml.replace("<cNBS>", "<cTribMun>001</cTribMun><cNBS>"), tent), antes);
});

// ---------- NBS x serviço (Anexo VIII v1.02) ----------
test("NBS x serviço: incompatibilidade confirmada bloqueia nos dois ambientes; a combinação certa passa", () => {
  const emp = { ...SIMPLES, ...GRUPO };
  assert.equal(Object.keys(ANEXO_VIII.itens).length, 208);
  assert.deepEqual(Object.keys(ANEXO_VIII.itens["1719"]), ["113022100", "113022200", "113022300"]);
  for (const amb of [1, 2]) {
    const d = R.decidirIbsCbs({ ...emp, cNBS: "109058000" }, nota("2026-12-16"), amb); // o caso achado na auditoria da NFS-e 22
    assert.equal(d.situacao, "bloquear");
    assert.match(d.mensagens.join(" "), /NBS 109058000 não combina com o serviço 171901: .*do item 15\.06, 17\.20, não do 17\.19\. Para o 17\.19, o anexo relaciona: 113022100, 113022200, 113022300\..*\(NBS da Configuração\.\)/);
    for (const n of ["113022100", "113022200", "113022300"]) assert.equal(R.decidirIbsCbs({ ...emp, cNBS: n }, nota("2026-12-16"), amb).situacao, "ok", n);
    assert.equal(R.decidirIbsCbs({ ...emp, cNBS: "109058000", cTribNac: "172001" }, nota("2026-12-16"), amb).situacao, "ok");
  }
});

test("NBS x serviço: vale o NBS da nota (cópia certa sai com a Configuração errada, e o contrário não); nada é alterado", () => {
  const errada = { ...SIMPLES, ...GRUPO, cNBS: "109058000" }, antes = JSON.stringify(errada);
  assert.equal(R.decidirIbsCbs(errada, nota("2026-12-16", { cNBS: "113022100" }), 2).situacao, "ok"); // como saiu a NFS-e 22
  const d = R.decidirIbsCbs({ ...SIMPLES, ...GRUPO }, nota("2026-12-16", { cNBS: "109058000" }), 2);
  assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens.join(" "), /\(NBS desta nota\.\)/);
  assert.equal(JSON.stringify(errada), antes);
  const av = R.avisosConfiguracao(errada, "2026-12-16").find((a) => a.campo === "cNBS");
  assert.equal(av.nivel, "bloqueio"); assert.match(av.texto, /não combina com o serviço 171901/);
  assert.ok(!R.avisosConfiguracao({ ...errada, cNBS: "113022100" }, "2026-12-16").some((a) => a.campo === "cNBS"));
});

test("NBS x serviço: vale também sem o grupo IBS/CBS; NBS ou item fora do Anexo VIII só avisa", () => {
  const d = R.decidirIbsCbs({ ...SIMPLES, cNBS: "109058000" }, nota("2026-12-16"), 2);
  assert.equal(d.situacao, "bloquear"); assert.match(d.mensagens[0], /não combina/);
  assert.equal(R.decidirIbsCbs({ ...SIMPLES, cNBS: "" }, nota("2026-12-16"), 2).situacao, "confirmar"); // sem NBS e sem grupo: segue a regra de antes
  const nbsFora = R.nbsDoServico("102020000", "171901"), itemFora = R.nbsDoServico("113022100", "990101");
  assert.deepEqual([nbsFora.situacao, itemFora.situacao], ["sem-correlacao", "sem-correlacao"]);
  assert.equal(R.nbsDoServico(Object.keys(ANEXO_VIII.itens["990201"])[0], "990201").situacao, "ok"); // itens 99 vão com 6 dígitos
  const a = R.decidirIbsCbs({ ...SIMPLES, cNBS: "102020000" }, nota("2026-12-16"), 2);
  assert.equal(a.situacao, "confirmar"); assert.match(a.avisos.join(" "), /não permite conferir se o NBS 102020000 combina com o serviço 171901/);
});
