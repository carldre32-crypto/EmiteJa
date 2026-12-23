// Etapa 2: cadastro do prestador com origem e data por campo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicarEdicao, origemDe, dadosDoEmit, sugerirDoEmit, aceitarSugestao, recusarSugestao, cadastroParaTela, normalizar } from "../src/cadastro.js";
import { montarDps } from "../src/nfse.js";

const CNPJ = "11343899000161";
// Mesmo formato do grupo emit da NFS-e real (nota 9): emit com enderNac, fone e e-mail vindos do Cadastro Nacional.
const nfse = ({ cnpj = CNPJ, fone = "9132428603", email = "BELEM@BLOISEOLIVEIRA.COM.BR", dhProc = "2026-12-08T11:30:06-03:00", nNFSe = "9", tomaFone = "3133334444", xLgr = "AVENIDA ROMULO MAIORANA" } = {}) =>
  `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS1"><xLocEmi>Belém</xLocEmi><nNFSe>${nNFSe}</nNFSe><dhProc>${dhProc}</dhProc>` +
  `<emit><CNPJ>${cnpj}</CNPJ><xNome>BLOIS E OLIVEIRA ASSESSORIA CONTABIL LTDA</xNome><enderNac><xLgr>${xLgr}</xLgr><nro>1873</nro><xBairro>MARCO</xBairro><cMun>1501402</cMun><UF>PA</UF><CEP>66093675</CEP></enderNac>` +
  `${fone ? `<fone>${fone}</fone>` : ""}${email ? `<email>${email}</email>` : ""}</emit>` +
  `<DPS><infDPS><prest><CNPJ>${cnpj}</CNPJ></prest><toma><CNPJ>44641193000135</CNPJ><xNome>INSTITUTO</xNome><fone>${tomaFone}</fone><email>tomador@exemplo.com</email></toma></infDPS></DPS></infNFSe></NFSe>`;
const EMP = { cnpj: CNPJ, razao: "BLOIS E OLIVEIRA ASSESSORIA CONTABIL LTDA", cep: "66093675", logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO" };

test("Configuração antiga (sem origens) é lida sem migração: preenchido = digitado sem data; vazio = sem origem", () => {
  assert.deepEqual(origemDe(EMP, "razao"), { origem: "manual", em: null, legado: true });
  assert.equal(origemDe(EMP, "fone"), null);
  const t = cadastroParaTela(EMP);
  assert.equal(t.origens.razao.legado, true); assert.deepEqual(t.sugestoes, []);
});

test("Salvar: só o campo mudado ganha origem e data; não mexido mantém; apagado guarda quando foi apagado", () => {
  const guardado = { ...EMP, fone: "9132428603", origens: { fone: { origem: "cadastro_nacional", em: "2026-12-08T11:30:06-03:00", nota: { nNFSe: "9" } } } };
  const r = aplicarEdicao(guardado, { ...EMP, fone: "(91) 3242-8603", email: "belem@bloiseoliveira.com.br", bairro: "" }, { em: "2026-12-09T12:00:00Z", por: "carlos em PC1" });
  assert.equal(r.origens.fone.origem, "cadastro_nacional");             // só mudou a máscara: mesmo valor, mesma origem
  assert.deepEqual(r.origens.email, { origem: "manual", em: "2026-12-09T12:00:00Z", por: "carlos em PC1" });
  assert.deepEqual(r.origens.bairro, { origem: "manual", em: "2026-12-09T12:00:00Z", por: "carlos em PC1", apagado: true }); assert.equal(r.valores.bairro, "");
  assert.equal(origemDe({ ...guardado, ...r.valores, origens: r.origens }, "bairro"), null);       // na tela: campo vazio, sem origem
  assert.equal(r.origens.razao, undefined);                              // não mudou: continua sem registro (legado)
});

test("Salvar: a tela só pode marcar 'consulta pública'; Cadastro Nacional vindo da tela vira digitado", () => {
  const r = aplicarEdicao({ ...EMP }, { fone: "9132428603", email: "X@Y.COM" },
    { origensTela: { fone: { origem: "importacao", fonte: "consulta pública do CNPJ" }, email: { origem: "cadastro_nacional" } }, em: "2026-12-09T12:00:00Z" });
  assert.equal(r.origens.fone.origem, "importacao"); assert.equal(r.origens.fone.fonte, "consulta pública do CNPJ");
  assert.equal(r.origens.email.origem, "manual");
});

test("Tela velha não desfaz o que mudou depois que ela abriu (campo não mexido fica com o valor guardado)", () => {
  const carregado = { fone: "", email: "" };
  const guardado = { ...EMP, fone: "9132428603", origens: { fone: { origem: "cadastro_nacional", em: "2026-12-08T11:30:06-03:00" } } };
  const r = aplicarEdicao(guardado, { ...EMP, fone: "", email: "A@B.COM" }, { carregado, em: "2026-12-09T12:00:00Z" });
  assert.equal(r.valores.fone, "9132428603"); assert.equal(r.origens.fone.origem, "cadastro_nacional");
  assert.equal(r.valores.email, "A@B.COM");
});

test("Lê o grupo emit (Cadastro Nacional) da NFS-e; dados do tomador não entram", () => {
  const d = dadosDoEmit(nfse({ tomaFone: "3133334444" }));
  assert.equal(d.cnpj, CNPJ); assert.equal(d.nNFSe, "9"); assert.equal(d.em, "2026-12-08T11:30:06-03:00");
  assert.equal(d.valores.fone, "9132428603"); assert.equal(d.valores.email, "BELEM@BLOISEOLIVEIRA.COM.BR");
  assert.equal(d.valores.logradouro, "AVENIDA ROMULO MAIORANA"); assert.equal(d.valores.cep, "66093675");
  assert.ok(!Object.values(d.valores).includes("3133334444")); assert.ok(!Object.values(d.valores).includes("tomador@exemplo.com"));
});

test("Campo vazio vira sugestão; nada é gravado no campo", () => {
  const l = sugerirDoEmit(EMP, dadosDoEmit(nfse()), { chave: "DPS1", tpAmb: 2 });
  assert.deepEqual(l.map((s) => [s.campo, s.tipo]), [["fone", "vazio"], ["email", "vazio"]]);
  assert.equal(l[0].nota.nNFSe, "9"); assert.equal(l[0].nota.tpAmb, 2); assert.equal(l[0].origem, "cadastro_nacional");
  assert.equal(EMP.fone, undefined);
});

test("Valor diferente do digitado: sugestão com os dois valores; o digitado não é trocado", () => {
  const emp = { ...EMP, fone: "9132412526", email: "BELEM@BLOISEOLIVEIRA.COM.BR" };      // telefone da nota 55
  const l = sugerirDoEmit(emp, dadosDoEmit(nfse()));
  assert.equal(l.length, 1); assert.equal(l[0].campo, "fone"); assert.equal(l[0].tipo, "conflito");
  assert.equal(l[0].atual, "9132412526"); assert.equal(l[0].valor, "9132428603");
  assert.equal(emp.fone, "9132412526");
});

test("Igual ao cadastro (mesmo com máscara ou acento): nenhuma sugestão", () => {
  const emp = { ...EMP, fone: "(91) 3242-8603", email: "belem@bloiseoliveira.com.br", logradouro: "Avenida Rômulo Maiorana" };
  assert.deepEqual(sugerirDoEmit(emp, dadosDoEmit(nfse())), []);
  assert.equal(normalizar("logradouro", "Avenida  Rômulo Maiorana"), "AVENIDA ROMULO MAIORANA");
});

test("NFS-e de outro CNPJ (tomador, outra empresa): nunca sugere", () => {
  assert.deepEqual(sugerirDoEmit(EMP, dadosDoEmit(nfse({ cnpj: "44641193000135" }))), []);
  assert.deepEqual(sugerirDoEmit({ ...EMP, cnpj: "" }, dadosDoEmit(nfse())), []);
});

test("Fonte mais antiga não troca mais nova: nota anterior à digitação não é sugerida", () => {
  const emp = { ...EMP, fone: "9132412526", email: "BELEM@BLOISEOLIVEIRA.COM.BR", origens: { fone: { origem: "manual", em: "2026-12-09T10:00:00Z" } } };
  assert.deepEqual(sugerirDoEmit(emp, dadosDoEmit(nfse({ dhProc: "2026-12-08T11:30:06-03:00" }))).map((s) => s.campo), []);
  // nota posterior à digitação: aparece como sugestão (não troca)
  assert.deepEqual(sugerirDoEmit(emp, dadosDoEmit(nfse({ dhProc: "2026-12-10T09:00:00-03:00" }))).map((s) => s.campo), ["fone"]);
});

test("Sugestão mais nova substitui a mais antiga do mesmo campo; a mais antiga não substitui a nova", () => {
  let l = sugerirDoEmit(EMP, dadosDoEmit(nfse({ fone: "9111111111", dhProc: "2026-12-05T10:00:00-03:00", nNFSe: "5" })));
  l = sugerirDoEmit({ ...EMP, sugestoes: l }, dadosDoEmit(nfse({ fone: "9132428603", dhProc: "2026-12-08T10:00:00-03:00", nNFSe: "9" })));
  assert.equal(l.filter((s) => s.campo === "fone").length, 1); assert.equal(l.find((s) => s.campo === "fone").valor, "9132428603");
  l = sugerirDoEmit({ ...EMP, sugestoes: l }, dadosDoEmit(nfse({ fone: "9111111111", dhProc: "2026-12-05T10:00:00-03:00", nNFSe: "5" })));
  assert.equal(l.find((s) => s.campo === "fone").valor, "9132428603");
});

test("Aceitar: campo recebe o valor com origem Cadastro Nacional, nota e data", () => {
  const emp = { ...EMP, sugestoes: sugerirDoEmit(EMP, dadosDoEmit(nfse()), { chave: "DPS1", tpAmb: 1 }) };
  const m = aceitarSugestao(emp, "fone", "9132428603", { agora: new Date("2026-12-09T13:00:00Z"), por: "carlos em PC1" });
  assert.equal(m.fone, "9132428603");
  assert.deepEqual(m.origens.fone, { origem: "cadastro_nacional", em: "2026-12-08T11:30:06-03:00", nota: { chave: "DPS1", nNFSe: "9", tpAmb: 1 }, aceitoEm: "2026-12-09T13:00:00.000Z", aceitoPor: "carlos em PC1" });
  assert.deepEqual(m.sugestoes.map((s) => s.campo), ["email"]);
  // valor que não é o da sugestão, ou sugestão inexistente: recusado
  assert.throws(() => aceitarSugestao(emp, "fone", "9999999999"), /não existe mais/);
  assert.throws(() => aceitarSugestao(emp, "razao", "X"), /não existe mais/);
});

test("Aceitar: se o campo mudou depois da sugestão, não troca", () => {
  const sug = sugerirDoEmit(EMP, dadosDoEmit(nfse()));
  assert.throws(() => aceitarSugestao({ ...EMP, fone: "9100000000", sugestoes: sug }, "fone", "9132428603"), /mudou depois da sugestão/);
});

test("Recusar: mantém o atual e o mesmo valor não volta a ser sugerido", () => {
  const emp = { ...EMP, fone: "9132412526" };
  emp.sugestoes = sugerirDoEmit(emp, dadosDoEmit(nfse()));
  const m = recusarSugestao(emp, "fone", "9132428603", { por: "carlos em PC1" });
  Object.assign(emp, m);
  assert.equal(emp.fone, "9132412526"); assert.equal(emp.sugestoes.filter((s) => s.campo === "fone").length, 0);
  assert.equal(sugerirDoEmit(emp, dadosDoEmit(nfse({ dhProc: "2026-12-20T10:00:00-03:00" }))).filter((s) => s.campo === "fone").length, 0);
  // outro valor diferente ainda aparece
  assert.equal(sugerirDoEmit(emp, dadosDoEmit(nfse({ fone: "9130000000" }))).filter((s) => s.campo === "fone").length, 1);
});

test("Telefone e e-mail do cadastro saem no grupo prest da DPS (sem mudar o leiaute)", () => {
  const emp = { cnpj: CNPJ, crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", opSimpNac: 3, regApTribSN: 1, im: "123456", fone: "(91) 3242-8603", email: "BELEM@BLOISEOLIVEIRA.COM.BR", cTribNac: "171901" };
  const dados = { descricao: "SERVICOS", retencao: 1, valor: 100, competencia: "2026-12-08", toma: { doc: "44641193000135", nome: "X", cMun: "3106200", cep: "30130011", logradouro: "A", numero: "1", bairro: "B" } };
  const { xml } = montarDps(emp, dados, { tpAmb: 2, serie: 1, nDPS: 1 });
  const prest = xml.match(/<prest>[\s\S]*?<\/prest>/)[0];
  assert.match(prest, /<fone>9132428603<\/fone><email>BELEM@BLOISEOLIVEIRA.COM.BR<\/email>/);
  const sem = montarDps({ ...emp, fone: "", email: "" }, dados, { tpAmb: 2, serie: 1, nDPS: 1 }).xml.match(/<prest>[\s\S]*?<\/prest>/)[0];
  assert.doesNotMatch(sem, /<fone>|<email>/);
});

// ---------- Etapa 3: tomadores ----------
import { tomadorDaNota, aceitarSugestaoTomador, CAMPOS_TOMADOR } from "../src/cadastro.js";
const TOMA = { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", email: "contato@instituto.org", fone: "3133334444", cep: "30130011",
  logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS", cMun: "3106200" };
const NOTA = (n, tpAmb = 1) => ({ chave: "DPS" + n, nNFSe: String(n), tpAmb });

test("Tomador novo vindo de NFS-e autorizada: criado com origem 'NFS-e autorizada', nota e data", () => {
  const r = tomadorDaNota(null, TOMA, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(9, 2) });
  assert.equal(r.doc, "44641193000135"); assert.equal(r.fone, "3133334444");
  assert.deepEqual(r.origens.fone, { origem: "nota", em: "2026-12-08T10:00:00-03:00", nota: NOTA(9, 2) });
  assert.equal(r.origens.complemento, undefined); assert.deepEqual(r.sugestoes, []);
});

test("Tomador antigo (sem origens): lido sem migração; nota preenche só o vazio e o diferente vira sugestão", () => {
  const antigo = { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", fone: "3100000000", cep: "30130011", ultimaNota: "2026-11-01" };
  assert.deepEqual(origemDe(antigo, "fone"), { origem: "manual", em: null, legado: true });
  const r = tomadorDaNota(antigo, TOMA, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(10) });
  assert.equal(r.fone, "3100000000");                                         // não trocado
  assert.equal(r.origens.fone, undefined);                                    // continua sem registro (legado)
  assert.equal(r.email, "contato@instituto.org"); assert.equal(r.origens.email.origem, "nota");
  assert.deepEqual(r.sugestoes.map((s) => [s.campo, s.valor, s.atual]), [["fone", "3133334444", "3100000000"]]);
  assert.equal(antigo.email, undefined);                                      // não altera o objeto recebido
});

test("Tomador: igual com máscara não sugere; nota mais antiga que o digitado não sugere; recusado não volta", () => {
  const t = { ...TOMA, fone: "(31) 3333-4444", origens: { numero: { origem: "manual", em: "2026-12-09T10:00:00Z" } }, numero: "2900" };
  assert.deepEqual(tomadorDaNota(t, TOMA, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(9) }).sugestoes, []);
  const r = tomadorDaNota(t, TOMA, { em: "2026-12-10T10:00:00-03:00", nota: NOTA(11) });
  assert.deepEqual(r.sugestoes.map((s) => s.campo), ["numero"]);
  const rec = { ...r, ...recusarSugestao(r, "numero", "2881") };
  assert.deepEqual(tomadorDaNota(rec, TOMA, { em: "2026-12-11T10:00:00-03:00", nota: NOTA(12) }).sugestoes, []);
});

test("Tomador: aceitar grava a origem da sugestão (nota e data); campo mudado depois não troca", () => {
  const r = tomadorDaNota({ doc: TOMA.doc, nome: "INSTITUTO", fone: "3100000000" }, TOMA, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(10) });
  const m = aceitarSugestaoTomador(r, "fone", "3133334444", { agora: new Date("2026-12-09T12:00:00Z"), por: "carlos em PC1" });
  assert.equal(m.fone, "3133334444");
  assert.deepEqual(m.origens.fone, { origem: "nota", em: "2026-12-08T10:00:00-03:00", nota: NOTA(10), aceitoEm: "2026-12-09T12:00:00.000Z", aceitoPor: "carlos em PC1" });
  assert.throws(() => aceitarSugestaoTomador({ ...r, fone: "3199999999" }, "fone", "3133334444"), /mudou depois/);
});

test("Tomador: edição na tela marca só o que mudou; a tela não forja origem de nota", () => {
  const guardado = tomadorDaNota(null, TOMA, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(9) });
  const r = aplicarEdicao(guardado, { ...TOMA, numero: "2900", complemento: "SALA 2", bairro: "FUNCIONARIOS" },
    { campos: CAMPOS_TOMADOR, origensTela: { complemento: { origem: "importacao", fonte: "consulta pública do CNPJ" }, numero: { origem: "nota" } }, em: "2026-12-09T12:00:00Z", por: "carlos em PC1" });
  assert.equal(r.origens.numero.origem, "manual"); assert.equal(r.origens.complemento.origem, "importacao");
  assert.equal(r.origens.bairro.origem, "nota"); assert.equal(r.origens.nome.origem, "nota");
});

test("Tomador e prestador nunca se misturam", () => {
  // dados do tomador não têm campos do prestador e vice-versa
  const r = tomadorDaNota(null, { ...TOMA, razao: "X", im: "1", ie: "2" }, { em: "2026-12-08T10:00:00-03:00", nota: NOTA(9) });
  assert.equal(r.razao, undefined); assert.equal(r.im, undefined); assert.equal(r.ie, undefined);
  // NFS-e com tomador: as sugestões do prestador saem só do grupo emit
  assert.ok(!sugerirDoEmit(EMP, dadosDoEmit(nfse())).some((s) => /3133334444|tomador@/.test(s.valor)));
});

// ---------- Etapa 3, verificações finais ----------
import { maisAntiga } from "../src/cadastro.js";
const com = (r, m) => ({ ...r, ...m });
const D = (dia) => `2026-12-${String(dia).padStart(2, "0")}T10:00:00-03:00`;

test("Recusa seguida de edição manual: recusado não volta; valor novo sugere; digitar o recusado anula a recusa", () => {
  let r = tomadorDaNota({ doc: TOMA.doc, ...TOMA, fone: "3100000000" }, { ...TOMA, fone: "3133334444" }, { em: D(5), nota: NOTA(5) });
  r = com(r, recusarSugestao(r, "fone", "3133334444", { agora: new Date(D(6)) }));
  // edição manual depois da recusa (para outro valor)
  r = com(r, aplicarEdicao(r, { fone: "3122222222" }, { campos: CAMPOS_TOMADOR, em: D(7) })); r = com(r, { fone: "3122222222" });
  assert.equal(r.origens.fone.origem, "manual");
  // nota posterior com o valor recusado: não reaparece
  assert.deepEqual(tomadorDaNota(r, { ...TOMA, fone: "3133334444" }, { em: D(8), nota: NOTA(8) }).sugestoes, []);
  // nota posterior com valor novo e diferente: sugere
  assert.deepEqual(tomadorDaNota(r, { ...TOMA, fone: "3155555555" }, { em: D(8), nota: NOTA(8) }).sugestoes.map((s) => s.valor), ["3155555555"]);
  // a pessoa digita o valor que tinha recusado: a recusa sai (não fica registro contraditório)
  const r2 = aplicarEdicao(r, { fone: "3133334444" }, { campos: CAMPOS_TOMADOR, em: D(9) });
  assert.equal(r2.sugestoesRecusadas.filter((x) => x.campo === "fone").length, 0);
});

test("Edição manual de campo com sugestão pendente: a sugestão velha sai (não fica conflito para aceitar depois)", () => {
  const r = tomadorDaNota({ doc: TOMA.doc, ...TOMA, fone: "3100000000" }, { ...TOMA, fone: "3133334444" }, { em: D(5), nota: NOTA(5) });
  assert.equal(r.sugestoes.length, 1);
  const e = aplicarEdicao(r, { fone: "3122222222" }, { campos: CAMPOS_TOMADOR, em: D(6) });
  assert.deepEqual(e.sugestoes, []);
  // prestador: mesma regra
  const emp = { ...EMP, fone: "9132412526" }; emp.sugestoes = sugerirDoEmit(emp, dadosDoEmit(nfse()));
  assert.deepEqual(aplicarEdicao(emp, { fone: "9130000000" }, { em: D(10) }).sugestoes.map((s) => s.campo), ["email"]);
});

test("Aceitar não deixa resíduo: sugestões do campo e recusa do mesmo valor saem; nota seguinte igual não gera nada", () => {
  let r = tomadorDaNota({ doc: TOMA.doc, ...TOMA, fone: "3100000000" }, { ...TOMA, fone: "3133334444" }, { em: D(5), nota: NOTA(5) });
  r.sugestoesRecusadas = [{ campo: "fone", valor: "3133334444", em: D(4) }];            // registro velho e contraditório
  r = com(r, aceitarSugestaoTomador(r, "fone", "3133334444", { agora: new Date(D(6)) }));
  assert.deepEqual(r.sugestoes.filter((s) => s.campo === "fone"), []); assert.deepEqual(r.sugestoesRecusadas, []);
  assert.deepEqual(tomadorDaNota(r, { ...TOMA, fone: "3133334444" }, { em: D(7), nota: NOTA(7) }).sugestoes.filter((s) => s.campo === "fone"), []);
  const emp = { ...EMP, fone: "9132412526", sugestoesRecusadas: [{ campo: "fone", valor: "9132428603" }] };
  emp.sugestoes = [{ campo: "fone", valor: "9132428603", atual: "9132412526", tipo: "conflito", origem: "cadastro_nacional", em: D(8), nota: NOTA(8) }];
  const m = aceitarSugestao(emp, "fone", "9132428603");
  assert.deepEqual(m.sugestoes, []); assert.deepEqual(m.sugestoesRecusadas, []);
});

test("Nota antiga processada depois de uma mais nova: cadastro mais novo preservado em todos os campos", () => {
  const novo = { ...TOMA, email: "novo@instituto.org", fone: "3199999999", numero: "3000", complemento: "SALA 9" };
  let r = tomadorDaNota(null, novo, { em: D(20), nota: NOTA(20) });
  const antes = JSON.parse(JSON.stringify(r));
  const velha = { ...TOMA, email: "antigo@instituto.org", fone: "3100000000", numero: "2881", complemento: "", nome: "NOME ANTIGO" };
  r = tomadorDaNota(r, velha, { em: D(1), nota: NOTA(1) });
  assert.deepEqual(r, antes);                                                   // nenhum campo, origem ou sugestão mudou
  // campo apagado à mão depois: nota antiga não preenche de novo
  let a = com(r, aplicarEdicao(r, { complemento: "" }, { campos: CAMPOS_TOMADOR, em: D(21) })); a = com(a, { complemento: "" });
  assert.equal(tomadorDaNota(a, { ...TOMA, complemento: "SALA 1" }, { em: D(2), nota: NOTA(2) }).complemento, "");
  // campo que nunca teve dado: nota antiga pode preencher (não há nada mais novo)
  assert.equal(tomadorDaNota({ doc: TOMA.doc, nome: "X" }, { ...TOMA, complemento: "SALA 1" }, { em: D(2), nota: NOTA(2) }).complemento, "SALA 1");
});

test("Nota antiga não substitui sugestão mais nova (tomador e prestador); sem data, não passa à frente de quem tem", () => {
  let r = tomadorDaNota({ doc: TOMA.doc, ...TOMA, fone: "3100000000" }, { ...TOMA, fone: "3177777777" }, { em: D(15), nota: NOTA(15) });
  r = tomadorDaNota(r, { ...TOMA, fone: "3166666666" }, { em: D(3), nota: NOTA(3) });
  assert.deepEqual(r.sugestoes.map((s) => [s.valor, s.nota.nNFSe]), [["3177777777", "15"]]);
  r = tomadorDaNota(r, { ...TOMA, fone: "3155555555" }, { em: undefined, nota: NOTA(0) });
  assert.deepEqual(r.sugestoes.map((s) => s.valor), ["3177777777"]);
  let l = sugerirDoEmit(EMP, dadosDoEmit(nfse({ fone: "9177777777", dhProc: D(15) })));
  l = sugerirDoEmit({ ...EMP, sugestoes: l }, dadosDoEmit(nfse({ fone: "9166666666", dhProc: D(3) })));
  assert.equal(l.find((s) => s.campo === "fone").valor, "9177777777");
  // prestador: nota antiga não sugere em campo apagado à mão depois
  const emp = { ...EMP, fone: "", origens: { fone: { origem: "manual", em: D(10), apagado: true } } };
  assert.deepEqual(sugerirDoEmit(emp, dadosDoEmit(nfse({ dhProc: D(8) }))).filter((s) => s.campo === "fone"), []);
  assert.equal(maisAntiga(undefined, D(1)), true); assert.equal(maisAntiga(D(1), undefined), false); assert.equal(maisAntiga(D(2), D(1)), false);
});
