// Etapa 6: prévia informativa do IBS/CBS. Cenários válidos, incompletos, divergentes e com dados ausentes.
// Referências reais: nota 55 (produção, competência 12/2026) e nota 9 (Produção Restrita, que calculou com 2027).
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.join(AQUI, "..");
const require = createRequire(import.meta.url);
let previaIbsCbs, compararComNfse, classificacaoDaNota, montarDps, conferirNfse;

before(async () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-previa-")), "previa.cjs");
  await build({ stdin: { contents: 'export * from "./src/ibscbs-previa.js"; export { montarDps } from "./src/nfse.js"; export { conferirNfse } from "./src/ibscbs.js";', resolveDir: RAIZ, loader: "js" },
    bundle: true, platform: "node", format: "cjs", outfile: out, loader: { ".pem": "text" }, logLevel: "error" });
  ({ previaIbsCbs, compararComNfse, classificacaoDaNota, montarDps, conferirNfse } = require(out));
});

const CL = { cst: "200", cClassTrib: "200052", cIndOp: "100301", origem: "empresa" };
const base = (extra = {}) => ({ competencia: "2026-12-01", retencao: 1, valor: 1621, classificacao: CL, nbs: "113022100", regime: 3, simples: true, tpAmb: 1, ...extra });
const tipos = (p) => [...p.pendencias, ...p.avisos].map((x) => `${x.tipo}:${x.campo}`).sort();

test("Válido, competência 12/2026 em produção: confere com a nota 55 (IBS 1,13 + 0,00; CBS 10,21)", () => {
  const p = previaIbsCbs(base());
  assert.equal(p.informativa, true);
  assert.equal(p.situacao, "completa", JSON.stringify(tipos(p)));
  assert.equal(p.base.bc, 1621);
  assert.deepEqual([p.aliquotas.ibsUf.cheia, p.aliquotas.ibsUf.reducao, p.aliquotas.ibsUf.efetiva], [0.1, 30, 0.07]);
  assert.deepEqual([p.aliquotas.cbs.cheia, p.aliquotas.cbs.efetiva], [0.9, 0.63]);
  // valores impressos no DANFSe da nota 55 (produção, 01/12/2026)
  assert.deepEqual([p.valores.ibsUf, p.valores.ibsMun, p.valores.cbs, p.valores.total], [1.13, 0, 10.21, 11.34]);
  assert.equal(p.classificacao.descricao, "Prestação de serviços de profissões intelectuais");
  assert.equal(p.classificacao.admitidaPeloNbs, true);
  assert.deepEqual(p.pendencias, []);
});

test("2027: jan e fev em transição (sem conta, com aviso); de 03/2027 CBS 10,4% (Res. Senado 61/2026 e LC 214, art. 347); 2028 provisória", () => {
  for (const c of ["2027-01", "2027-02-15"]) {
    const t = previaIbsCbs(base({ competencia: c, regime: 3 }));
    assert.equal(t.situacao, "sem-calculo"); assert.equal(t.valores, null);
    assert.ok(t.pendencias.some((x) => x.campo === "competencia" && /período de transição.*01\/03\/2027.*Atos Conjuntos RFB\/CGIBS 4\/2026 e 7\/2026/.test(x.texto)), c);
  }
  // 1.621,00 com 30% de redução (200052): IBS 0,05% x 0,7 = 0,57 cada; CBS 10,4% x 0,7 = 7,28% = 118,01
  const p = previaIbsCbs(base({ competencia: "2027-03", regime: 3 }));
  assert.deepEqual([p.valores.ibsUf, p.valores.ibsMun, p.valores.ibs, p.valores.cbs], [0.57, 0.57, 1.14, 118.01]);
  assert.equal(p.aliquotas.cbs.cheia, 10.4); assert.equal(p.aliquotas.provisoria, false);
  assert.match(p.aliquotas.fonte, /Resolução do Senado nº 61\/2026/);
  assert.equal(p.situacao, "completa");
  const q = previaIbsCbs(base({ competencia: "2028-01", regime: 3 }));
  assert.equal(q.situacao, "incompleta"); assert.deepEqual(tipos(q), ["incerto:aliquotaCbs", "informativo:cIndOp"]);
});

test("Critério de \"Completa\": só com classificação e NBS conferidos e sem ressalva; os valores não mudam", () => {
  const ok = previaIbsCbs(base());
  assert.equal(ok.situacao, "completa");
  assert.deepEqual(ok.conferencias, { cstCombina: true, usoEmNfse: true, nbsAdmite: true, vigenciaDefinitiva: true, cIndOp: "formato" });
  const valores = JSON.stringify(ok.valores);
  // cada ponto não conferido rebaixa para "incompleta", sem mexer na conta
  const casos = {
    "sem NBS": base({ nbs: "" }),
    "NBS fora da tabela": base({ nbs: "999999999" }),
    "NBS com dígitos a menos": base({ nbs: "11302210" }),
    "cClassTrib não listado para o NBS": base({ classificacao: { ...CL, cClassTrib: "200028" } }),
    "sem cIndOp": base({ classificacao: { ...CL, cIndOp: "" } }),
    "CBS provisória (2028)": base({ competencia: "2028-01", regime: 3 }),
    "empresa fora do Simples (base sem ISS)": base({ regime: "normal", simples: false }),
  };
  for (const [nome, e] of Object.entries(casos)) {
    const p = previaIbsCbs(e);
    assert.equal(p.situacao, "incompleta", nome);
    if (nome === "sem NBS" || nome === "NBS fora da tabela" || nome === "NBS com dígitos a menos" || nome === "sem cIndOp" || nome === "empresa fora do Simples (base sem ISS)") assert.equal(JSON.stringify(p.valores), valores, nome);
  }
  // ressalva do contador: sem conta, nunca "completa"
  assert.equal(previaIbsCbs(base({ regime: "mei" })).situacao, "sem-calculo");
  assert.equal(previaIbsCbs(base({ classificacao: { cst: "410", cClassTrib: "410001", cIndOp: "100301" } })).situacao, "sem-calculo");
});

test("Comparação com a NFS-e autorizada: nota 9 (teste) difere da prévia de 12/2026 por causa do ambiente, não do EmiteJá", () => {
  const xml = fs.readFileSync(path.join(AQUI, "fixtures", "nfse-nota9-anonima.xml"), "utf8");
  const p = previaIbsCbs(base({ competencia: "2026-12-08", tpAmb: 2 }));
  const c = compararComNfse(p, xml, { tpAmb: 2 });
  assert.equal(c.ok, false);
  assert.equal(c.causaProvavel, "ambiente");
  assert.deepEqual(c.diferencas.map((d) => d.campo).sort(), ["pCBS", "pIBSMun", "pIBSUF", "vCBS", "vIBSMun", "vIBSUF"]);
  assert.ok(p.avisos.some((a) => a.campo === "ambiente" && /não é erro do EmiteJá/.test(a.texto)));
  // a Produção Restrita usou IBS 0,05% + 0,05% (igual a 2027) e CBS 11,2% (estimativa antiga): contra 03/2027 só a CBS difere
  const c27 = compararComNfse(previaIbsCbs(base({ competencia: "2027-03", regime: 3 })), xml, { tpAmb: 2 });
  assert.deepEqual(c27.diferencas.map((d) => d.campo).sort(), ["pCBS", "vCBS"]); assert.equal(c27.causaProvavel, "ambiente");
  assert.equal(compararComNfse(p, "<NFSe><infNFSe></infNFSe></NFSe>"), null);  // nota sem IBS/CBS: nada a comparar
});

test("Incompleto: sem classificação, sem cIndOp, sem competência ou sem valor não gera valor", () => {
  let p = previaIbsCbs(base({ classificacao: { cst: "", cClassTrib: "", cIndOp: "", origem: null } }));
  assert.equal(p.situacao, "sem-calculo"); assert.equal(p.valores, null);
  assert.ok(tipos(p).includes("ausente:classificacao") && tipos(p).includes("ausente:cIndOp"));
  p = previaIbsCbs(base({ classificacao: { ...CL, cIndOp: "" } }));
  assert.equal(p.situacao, "incompleta"); assert.deepEqual(tipos(p), ["ausente:cIndOp"]);
  assert.ok(p.valores);                                            // cIndOp não muda a conta, mas fica marcado
  p = previaIbsCbs(base({ competencia: "" }));
  assert.equal(p.valores, null); assert.deepEqual(tipos(p), ["ausente:competencia"]);
  p = previaIbsCbs(base({ valor: "" }));
  assert.equal(p.valores, null); assert.deepEqual(tipos(p), ["ausente:valor"]);
  p = previaIbsCbs(base({ competencia: "2029-03" }));
  assert.equal(p.valores, null); assert.deepEqual(tipos(p), ["incerto:competencia"]);
});

test("Divergente: CST que não combina com o cClassTrib e cClassTrib fora da lista do NBS", () => {
  let p = previaIbsCbs(base({ classificacao: { ...CL, cst: "000" } }));
  assert.ok(tipos(p).includes("divergente:cst")); assert.equal(p.valores, null);  // não calcula com combinação errada
  p = previaIbsCbs(base({ classificacao: { ...CL, cClassTrib: "200028" } }));   // educação: não vale para o NBS da contabilidade
  assert.ok(tipos(p).includes("divergente:nbs"));
  assert.equal(p.classificacao.admitidaPeloNbs, false);
  assert.equal(p.classificacao.cClassTrib, "200028");             // nada trocado pela tabela
  assert.ok(p.valores);                                            // conta feita com o que a nota diz, marcada como incompleta
  assert.equal(p.situacao, "incompleta");
});

test("Dados ausentes ou não calculáveis: código fora da tabela, CST sem conta simples, MEI, empresa fora do Simples", () => {
  let p = previaIbsCbs(base({ classificacao: { ...CL, cClassTrib: "200999" } }));
  assert.ok(tipos(p).includes("incerto:cClassTrib")); assert.equal(p.valores, null);
  p = previaIbsCbs(base({ classificacao: { cst: "410", cClassTrib: "410001", cIndOp: "100301" }, nbs: "" }));
  assert.ok(tipos(p).includes("contabil:cst")); assert.equal(p.valores, null);
  assert.ok(tipos(p).includes("incerto:nbs"));
  p = previaIbsCbs(base({ regime: "mei" }));
  assert.ok(tipos(p).includes("contabil:regime")); assert.equal(p.valores, null);
  p = previaIbsCbs(base({ regime: "normal", simples: false }));
  assert.ok(tipos(p).includes("incerto:base"));                     // ISS fora da base: não presume o valor
  assert.equal(p.base.bc, 1621);
  p = previaIbsCbs(base({ regime: null }));
  assert.ok(tipos(p).includes("incerto:regime")); assert.equal(p.valores, null);
});

test("Simples puro: sem alíquota, redução nem valor do regime regular, em 2026 e depois; híbrido só calcula o IBS", () => {
  for (const [c, lei] of [["2026-12-01", /art\. 348, III, c/], ["2027-01-15", /art\. 41, § 2º/], ["2027-03", /art\. 41, § 2º/], ["2028-01", /art\. 41, § 2º/]]) {
    const p = previaIbsCbs(base({ competencia: c, regime: 1 }));
    assert.equal(p.valores, null, c); assert.equal(p.aliquotas, null, c);
    assert.equal(p.situacao, "no-das", c); assert.deepEqual(tipos(p), [], c);
    assert.match(p.noDas, lei); assert.match(p.noDas, /a redução do cClassTrib não se aplica/);
    assert.equal(p.classificacao.cClassTrib, "200052");              // a classificação da operação não é trocada
  }
  assert.equal(previaIbsCbs(base({ regime: 1, classificacao: { ...CL, cIndOp: "" } })).situacao, "incompleta");  // o que falta na nota continua avisado
  assert.match(previaIbsCbs(base({ regime: "mei" })).noDas, /DAS-MEI/);
  for (const regime of [2, 3, "normal"]) assert.equal(previaIbsCbs(base({ regime })).noDas, null);
  const h = previaIbsCbs(base({ competencia: "2027-03", regime: 2 }));
  assert.deepEqual([h.aliquotas.cbs, h.valores.cbs, h.valores.ibs, h.valores.total], [null, null, 1.14, 1.14]);
  assert.ok(tipos(h).includes("informativo:regime"));
  // conferência da nota autorizada: refaz a conta que o Sistema Nacional põe na nota, com o aviso de que é informativa
  const g = previaIbsCbs(base({ regime: 1, comoGoverno: true }));
  assert.equal(g.valores.total, 11.34); assert.match(g.noDas, /informativo, não é valor devido/);
});

test("Classificação: só a da nota ou a da empresa; nunca deduzida por CNPJ ou NBS", () => {
  assert.deepEqual(classificacaoDaNota({ cnpj: "11343899000161", cNBS: "113022100" }, {}), { cst: "", cClassTrib: "", cIndOp: "", origem: null });
  assert.equal(classificacaoDaNota({ cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" }, {}).origem, "empresa");
  const daNota = classificacaoDaNota({ cstIbsCbs: "200", cClassTrib: "200052" }, { ibsCbs: { cst: "000", cClassTrib: "000001", cIndOp: "" } });
  assert.deepEqual(daNota, { cst: "000", cClassTrib: "000001", cIndOp: "", origem: "nota" });
});

test("A prévia não entra na DPS: a DPS leva só CST, cClassTrib e cIndOp, iguais à classificação mostrada", () => {
  const emp = { cnpj: "11343899000161", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", fone: "9132428603" };
  const d = { retencao: 1, valor: 1621, descricao: "SERVICO", competencia: "2026-12-01" };
  const opts = { tpAmb: 2, serie: 1, nDPS: 1, agora: new Date("2026-12-10T12:00:00Z") };
  const antes = montarDps(emp, d, opts);
  const p = previaIbsCbs({ ...base(), classificacao: classificacaoDaNota(emp, d) });
  const depois = montarDps(emp, d, opts);
  const xml = typeof antes === "string" ? antes : antes.xml;
  assert.equal(JSON.stringify(depois), JSON.stringify(antes));      // calcular a prévia não muda a DPS
  const grupo = xml.match(/<IBSCBS>[\s\S]*<\/IBSCBS>/)[0];
  assert.match(grupo, new RegExp(`<cIndOp>${p.classificacao.cIndOp}</cIndOp>`));
  assert.match(grupo, new RegExp(`<CST>${p.classificacao.cst}</CST><cClassTrib>${p.classificacao.cClassTrib}</cClassTrib>`));
  assert.doesNotMatch(grupo, /vBC|pIBS|pCBS|vIBS|vCBS|pRed/);       // nenhum valor da prévia
  assert.equal(d.ibsCbs, undefined);                                // e os dados da nota continuam sem ibsCbs
});

test("Prévia: NBS conferido pelo Anexo VIII v1.02 (sem classificações gerais), INDOP do anexo e fundamento pendente", () => {
  // contabilidade com 000001: fora da correlação oficial
  let p = previaIbsCbs(base({ classificacao: { ...CL, cst: "000", cClassTrib: "000001" } }));
  assert.equal(p.classificacao.admitidaPeloNbs, false); assert.equal(p.classificacao.fonteNbs, "anexo-viii");
  assert.ok(p.avisos.some((a) => a.campo === "nbs" && /Anexo VIII v1\.02\), o NBS 113022100 só admite cClassTrib 200052/.test(a.texto)));
  // cIndOp diferente do INDOP do Anexo VIII: aviso informativo
  p = previaIbsCbs(base({ classificacao: { ...CL, cIndOp: "030101" } }));
  assert.ok(p.avisos.some((a) => a.campo === "cIndOp" && /relaciona ao NBS 113022100 o cIndOp 100301/.test(a.texto)));
  // NBS fora do Anexo VIII: incerto, conferido só na Calculadora
  p = previaIbsCbs(base({ nbs: "102020000", classificacao: { ...CL, cst: "000", cClassTrib: "000001" } }));
  assert.equal(p.classificacao.fonteNbs, "calculadora"); assert.ok(tipos(p).includes("incerto:nbs"));
  // NBS fora do Anexo B
  p = previaIbsCbs(base({ nbs: "109044000" }));
  assert.ok(p.avisos.some((a) => a.campo === "nbs" && /E0316/.test(a.texto)));
  // nome da V0074 e artigo pendente, sem inventar
  p = previaIbsCbs(base({ classificacao: { cst: "200", cClassTrib: "200056", cIndOp: "100301" } }));
  assert.match(p.classificacao.descricao, /redução de alíquota de 30% realizado por autônomo/);
  assert.match(p.classificacao.artigo, /pendente de validação/);
});

test("Conferência da NFS-e autorizada: jan/fev 2027 não acusa diferença e devolve o aviso de transição; 03/2027 confere com 10,4%", () => {
  const xml = fs.readFileSync(path.join(AQUI, "fixtures", "nfse-nota9-anonima.xml"), "utf8");   // calculada com CBS 11,2%
  const t = conferirNfse(xml, "2027-02-10", 3);
  assert.equal(t.ok, true); assert.equal(t.transicao, true); assert.deepEqual(t.divergencias, []);
  assert.match(t.aviso, /período de transição/);
  const m = conferirNfse(xml, "2027-03-10", 3);
  assert.equal(m.ok, false); assert.deepEqual(m.divergencias, ["CBS 11,20% em vez de 10,40%"]);
  assert.equal(conferirNfse(xml, "2026-12-10", 3).transicao, undefined);
});
