// Etapa 4: cópia personalizada de NFS-e (regras puras de src/copia.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarCopia, GRUPOS_COPIA, competenciaValida } from "../src/copia.js";

const TODOS = GRUPOS_COPIA.map((g) => g.id);
const ORIGEM = { descricao: "SERVICOS DE ASSESSORIA CONTABIL REF. OUTUBRO/2026", valor: 1621, observacoes: "Pagamento ref. outubro/2026", retencao: 2, aliquota: 2,
  cTribNac: "171901", cTribMun: "001", cNBS: "113022100", cLocPrestacao: "1501402", competencia: "2026-10-15",
  ibsCbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301" },
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", email: "antigo@instituto.org", fone: "3133334444", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS", cMun: "3106200" } };
const EMP = { cnpj: "11343899000161", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: 2 };
const CADASTRO = { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", email: "novo@instituto.org", fone: "3133334444", cep: "30130011", logradouro: "AFONSO PENA", numero: "3000", bairro: "FUNCIONARIOS", cMun: "3106200", origens: {}, sugestoes: [] };

test("Copia só os grupos escolhidos; nada escolhido = só a competência nova", () => {
  const r = montarCopia(ORIGEM, { grupos: ["descricao", "codigos"], competencia: "2026-11-15", emp: EMP });
  assert.deepEqual(r.dados, { competencia: "2026-11-15", descricao: ORIGEM.descricao, cTribNac: "171901", cTribMun: "001", cNBS: "113022100" });
  assert.deepEqual(r.copiado, ["Descrição do serviço", "Códigos do serviço (nacional, municipal e NBS)"]);
  assert.ok(r.naoCopiado.includes("Valor") && r.naoCopiado.includes("Tomador (do cadastro atual)"));
  assert.deepEqual(montarCopia(ORIGEM, { grupos: [], competencia: "2026-11-15", emp: EMP }).dados, { competencia: "2026-11-15" });
});

test("Competência: obrigatória e sempre a da nova operação (nunca a da nota antiga)", () => {
  assert.throws(() => montarCopia(ORIGEM, { grupos: TODOS, emp: EMP }), /competência válida/);
  assert.throws(() => montarCopia(ORIGEM, { grupos: TODOS, competencia: "11/2026", emp: EMP }), /competência válida/);
  assert.equal(montarCopia(ORIGEM, { grupos: TODOS, competencia: "2026-11-15", emp: EMP }).dados.competencia, "2026-11-15");
});

test("Classificação IBS/CBS nunca é copiada; aviso quando a antiga era diferente da atual da empresa", () => {
  const r = montarCopia(ORIGEM, { grupos: TODOS, competencia: "2026-11-15", emp: EMP });
  assert.equal(r.dados.ibsCbs, undefined);
  assert.ok(r.avisos.some((a) => /CST 000, cClassTrib 000001.*CST 200, cClassTrib 200052/.test(a)));
  const igual = montarCopia({ ...ORIGEM, ibsCbs: { cst: "200", cClassTrib: "200052", cIndOp: "100301" } }, { grupos: TODOS, competencia: "2026-11-15", emp: EMP });
  assert.ok(!igual.avisos.some((a) => /cClassTrib/.test(a)));
  const semEmp = montarCopia(ORIGEM, { grupos: TODOS, competencia: "2026-11-15", emp: { cnpj: EMP.cnpj } });
  assert.ok(semEmp.avisos.some((a) => /nenhuma \(sai sem o grupo IBS\/CBS\)/.test(a)));
});

test("Tomador vem do cadastro atual (não da nota antiga), com aviso do que mudou", () => {
  const r = montarCopia(ORIGEM, { grupos: ["tomador"], competencia: "2026-11-15", tomadorCadastro: CADASTRO, emp: EMP });
  assert.equal(r.dados.toma.email, "novo@instituto.org"); assert.equal(r.dados.toma.numero, "3000");
  assert.equal(r.dados.toma.origens, undefined); assert.equal(r.dados.toma.sugestoes, undefined);     // só dados, nada do controle interno
  assert.ok(r.avisos.some((a) => /cadastro atual, diferentes da nota antiga em: e-mail, número/.test(a)));
  assert.equal(r.tomadorForaDoCadastro, false);
});

test("Tomador fora do cadastro: dados da nota antiga com aviso para conferir; não escolhido: nenhum tomador", () => {
  const r = montarCopia(ORIGEM, { grupos: ["tomador"], competencia: "2026-11-15", tomadorCadastro: null, emp: EMP });
  assert.equal(r.tomadorForaDoCadastro, true); assert.equal(r.dados.toma.email, "antigo@instituto.org");
  assert.ok(r.avisos.some((a) => /não está no cadastro/.test(a)));
  // cadastro de outro documento não serve
  assert.equal(montarCopia(ORIGEM, { grupos: ["tomador"], competencia: "2026-11-15", tomadorCadastro: { ...CADASTRO, doc: "11222333000181" }, emp: EMP }).tomadorForaDoCadastro, true);
  assert.equal(montarCopia(ORIGEM, { grupos: ["descricao"], competencia: "2026-11-15", tomadorCadastro: CADASTRO, emp: EMP }).dados.toma, undefined);
});

test("Retenção e alíquota: copiadas como estavam, sem cálculo; se não copiadas e a antiga retinha, aviso", () => {
  const r = montarCopia(ORIGEM, { grupos: ["iss"], competencia: "2026-11-15", emp: EMP });
  assert.equal(r.dados.retencao, 2); assert.equal(r.dados.aliquota, 2);
  const s = montarCopia(ORIGEM, { grupos: ["valor"], competencia: "2026-11-15", emp: EMP });
  assert.equal(s.dados.retencao, undefined); assert.equal(s.dados.aliquota, undefined);
  assert.ok(s.avisos.some((a) => /ISS retido/.test(a)));
  assert.ok(!montarCopia({ ...ORIGEM, retencao: 1 }, { grupos: ["valor"], competencia: "2026-11-15", emp: EMP }).avisos.some((a) => /ISS retido/.test(a)));
});

test("A nota original não é alterada; grupos desconhecidos e campos fora dos grupos não passam", () => {
  const antes = JSON.parse(JSON.stringify(ORIGEM));
  const o = { ...ORIGEM, prest: { cnpj: "X" }, numero: 99, chave: "DPS1" };
  const r = montarCopia(o, { grupos: [...TODOS, "prest", "competencia", "ibsCbs"], competencia: "2026-11-15", tomadorCadastro: CADASTRO, emp: EMP });
  assert.deepEqual(ORIGEM, antes);
  assert.deepEqual(Object.keys(r.dados).sort(), ["aliquota", "cLocPrestacao", "cNBS", "cTribMun", "cTribNac", "competencia", "descricao", "observacoes", "retencao", "toma", "valor"]);
  r.dados.toma.nome = "MUDEI"; assert.equal(CADASTRO.nome, "INSTITUTO PROGRAMADORES DO AMANHA");
});

test("Competência: datas impossíveis rejeitadas", () => {
  for (const v of ["2026-13-45", "2026-02-30", "2026-02-29", "2026-04-31", "2026-00-10", "2026-11-00", "1999-12-01", "2100-01-01", "2026-1-5", "15/11/2026", "", null, undefined, "2026-11-15T00:00"])
    assert.equal(competenciaValida(v), false, String(v));
  for (const v of ["2026-11-15", "2028-02-29", "2026-12-31", "2027-01-01"]) assert.equal(competenciaValida(v), true, v);
  assert.throws(() => montarCopia(ORIGEM, { grupos: TODOS, competencia: "2026-02-30", emp: EMP }), /competência válida/);
  assert.throws(() => montarCopia(ORIGEM, { grupos: TODOS, competencia: "2026-13-45", emp: EMP }), /competência válida/);
});

test("Tomador cadastrado com campo vazio: fica vazio (nada da nota antiga) e o aviso diz quais", () => {
  const cad = { ...CADASTRO, email: "", fone: undefined, complemento: "" };
  const r = montarCopia(ORIGEM, { grupos: ["tomador"], competencia: "2026-11-15", tomadorCadastro: cad, emp: EMP });
  assert.equal(r.dados.toma.email, undefined); assert.equal(r.dados.toma.fone, undefined);
  assert.deepEqual(r.camposVazios, ["email", "fone"]);                    // complemento: vazio também na nota antiga, não precisa avisar
  assert.ok(r.avisos.some((a) => /Ficam vazios .*: e-mail, telefone\. Confira/.test(a)));
  assert.ok(!r.avisos.some((a) => /diferentes da nota antiga em: .*e-mail/.test(a)));
  assert.equal(r.tomadorForaDoCadastro, false);
});

test("Código copiado diferente da Configuração: a nota usa o da nota antiga e avisa; igual ou vazio na Configuração, sem aviso", () => {
  const r = montarCopia(ORIGEM, { grupos: ["codigos"], competencia: "2026-11-15", emp: { ...EMP, cNBS: "109058000", cTribNac: "171901" } });
  assert.equal(r.dados.cNBS, "113022100");
  assert.equal(r.avisos.filter((a) => /é diferente do da Configuração/.test(a)).length, 1);
  assert.match(r.avisos.join(" "), /NBS da nota antiga \(113022100\) é diferente do da Configuração \(109058000\)/);
  assert.ok(!montarCopia(ORIGEM, { grupos: ["codigos"], competencia: "2026-11-15", emp: EMP }).avisos.some((a) => /diferente do da Configuração/.test(a)));
  assert.ok(!montarCopia(ORIGEM, { grupos: [], competencia: "2026-11-15", emp: { ...EMP, cNBS: "109058000" } }).avisos.some((a) => /diferente do da Configuração/.test(a)));
});
