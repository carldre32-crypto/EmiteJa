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

test("Salvar: só o campo mudado ganha origem e data; não mexido mantém; apagado perde a origem", () => {
  const guardado = { ...EMP, fone: "9132428603", origens: { fone: { origem: "cadastro_nacional", em: "2026-12-08T11:30:06-03:00", nota: { nNFSe: "9" } } } };
  const r = aplicarEdicao(guardado, { ...EMP, fone: "(91) 3242-8603", email: "belem@bloiseoliveira.com.br", bairro: "" }, { em: "2026-12-09T12:00:00Z", por: "carlos em PC1" });
  assert.equal(r.origens.fone.origem, "cadastro_nacional");             // só mudou a máscara: mesmo valor, mesma origem
  assert.deepEqual(r.origens.email, { origem: "manual", em: "2026-12-09T12:00:00Z", por: "carlos em PC1" });
  assert.equal(r.origens.bairro, undefined); assert.equal(r.valores.bairro, "");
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
  const emp = { cnpj: CNPJ, crt: 1, opSimpNac: 3, regApTribSN: 1, im: "123456", fone: "(91) 3242-8603", email: "BELEM@BLOISEOLIVEIRA.COM.BR", cTribNac: "171901" };
  const dados = { descricao: "SERVICOS", valor: 100, competencia: "2026-12-08", toma: { doc: "44641193000135", nome: "X", cMun: "3106200", cep: "30130011", logradouro: "A", numero: "1", bairro: "B" } };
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
