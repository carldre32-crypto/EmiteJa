// Etapa 1: histórico de transmissão e E0314. Nenhum teste usa rede: o envio ao Emissor Nacional é simulado.
// Rodar: npm run testar
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as envio from "../src/envio.js";
import { montarDps } from "../src/nfse.js";
import { criarStore } from "../src/store.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const EMP = { cnpj: "11343899000161", crt: 1, opSimpNac: 3, regApTribSN: 1, im: "123456", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR",
  cTribNac: "171901", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", valor: 1621, cTribMun: "001", cNBS: "113022100", competencia: "2026-12-08",
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" } };
const OPC = (tpAmb) => ({ versao: tpAmb === 2 ? "1.02" : "1.01", leiaute: "20261124", semIm: false });
const E0314 = "E0314 · Código de tributação municipal não cadastrado para o município";

// Simula o Emissor Nacional: cada chamada devolve a próxima resposta da lista; guarda o XML recebido.
function governo(respostas) {
  const recebidos = [];
  const enviar = async (xml) => {
    recebidos.push(xml);
    const r = respostas.shift();
    if (r instanceof Error) { r.assinado = "<assinado>" + xml + "</assinado>"; throw r; }
    return { ...r, assinado: "<assinado>" + xml + "</assinado>", alertas: [] };
  };
  return { enviar, recebidos };
}
function cofre() {
  const arquivos = new Map();
  const guardar = (n, xml) => { const nome = `dps-tentativa-T-${n}.xml`; assert.ok(!arquivos.has(nome), "regravou tentativa"); arquivos.set(nome, xml); return nome; };
  return { guardar, arquivos };
}
const montar = (tpAmb, dados = DADOS) => (o) => montarDps(EMP, dados, { tpAmb, serie: 1, nDPS: 10, ...o });

test("Produção Restrita: E0314 reenvia sem o código municipal e registra as duas tentativas", async () => {
  const g = governo([{ autorizada: false, status: 400, erros: [E0314] }, { autorizada: true, chave: "X" }]);
  const c = cofre();
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: c.guardar });
  assert.equal(r.r.autorizada, true);
  assert.equal(r.tentativas.length, 2);
  assert.match(g.recebidos[0], /<cTribMun>001<\/cTribMun>/);       // a primeira tentativa levou o código
  assert.doesNotMatch(g.recebidos[1], /<cTribMun>/);                // a segunda, não
  const [t1, t2] = r.tentativas;
  assert.equal(t1.resultado, "rejeitada"); assert.deepEqual(t1.erros, [E0314]); assert.equal(t1.retirado, null);
  assert.equal(t2.resultado, "autorizada"); assert.equal(t2.retirado, "cTribMun"); assert.match(t2.motivoReenvio, /ambiente de teste recusou o código municipal 001/);
  assert.equal(c.arquivos.size, 2);                                 // XML da primeira tentativa guardado
  assert.match(c.arquivos.get(t1.arquivo), /<cTribMun>001/);
  const avisos = envio.avisosDeEnvio(r.tentativas, 2, "001");
  assert.equal(avisos.length, 1); assert.match(avisos[0], /ambiente de teste recusou o código municipal 001/);
});

test("Produção: E0314 para sem reenviar e não retira o código", async () => {
  const g = governo([{ autorizada: false, status: 400, erros: [E0314] }, { autorizada: true, chave: "NUNCA" }]);
  const c = cofre();
  const r = await envio.enviarComTentativas({ opc: OPC(1), tpAmb: 1, emp: EMP, dados: DADOS, montar: montar(1), enviar: g.enviar, guardar: c.guardar });
  assert.equal(g.recebidos.length, 1);
  assert.equal(r.parar.parar, "E0314"); assert.equal(r.parar.cTribMun, "001"); assert.match(r.parar.mensagem, /E0314/);
  assert.equal(r.tentativas.length, 1); assert.equal(r.tentativas[0].resultado, "rejeitada");
  assert.deepEqual(envio.avisosDeEnvio(r.tentativas, 1, "001"), []);
});

test("Produção com confirmação: a tentativa já sai sem o código e registra a confirmação como motivo", async () => {
  const g = governo([{ autorizada: true, chave: "X" }]);
  const r = await envio.enviarComTentativas({ opc: { ...OPC(1), semCTribMun: true, confirmacao: "id" }, tpAmb: 1, emp: EMP, dados: DADOS, montar: montar(1), enviar: g.enviar, guardar: cofre().guardar });
  assert.doesNotMatch(g.recebidos[0], /<cTribMun>/);
  assert.equal(r.tentativas[0].retirado, "cTribMun"); assert.match(r.tentativas[0].motivoReenvio, /confirmado pelo usuário/);
  assert.match(envio.avisosDeEnvio(r.tentativas, 1, "001")[0], /confirmado pelo usuário/);
});

test("Recusas conhecidas: cada reenvio registra campo retirado e motivo; nenhum campo sai em silêncio", async () => {
  const g = governo([
    { autorizada: false, erros: ["E1235 · Falha no esquema: TVerNFSe 'versao'"] },
    { autorizada: false, erros: ["E1235 · elemento indDest não esperado"] },
    { autorizada: false, erros: ["E0120 · inscrição municipal"] },
    { autorizada: false, erros: ["E0730 · tpRetPisCofins inválido para PIS"] },
    { autorizada: true, chave: "X" },
  ]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar });
  assert.equal(r.tentativas.length, 5);
  assert.deepEqual(r.tentativas.map((t) => t.retirado), [null, null, null, "IM", "tribFed/piscofins"]);
  assert.match(r.tentativas[1].motivoReenvio, /versão 1.01/);
  assert.match(r.tentativas[2].motivoReenvio, /leiaute 20261020/);
  assert.doesNotMatch(g.recebidos[3], /<IM>/);
  assert.doesNotMatch(g.recebidos[4], /<piscofins>/);
  // Todo XML anterior a uma retirada continha o campo retirado.
  assert.match(g.recebidos[2], /<IM>123456<\/IM>/); assert.match(g.recebidos[3], /<piscofins>/);
  assert.equal(envio.avisosDeEnvio(r.tentativas, 2, "001").length, 2);
});

test("Recusa desconhecida: para na primeira, sem reenvio", async () => {
  const g = governo([{ autorizada: false, erros: ["E0999 · outra coisa"] }]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar });
  assert.equal(r.tentativas.length, 1); assert.equal(r.parar, undefined); assert.equal(r.r.autorizada, false);
});

test("Falha de conexão: tentativa registrada como não enviada, com o XML guardado", async () => {
  const e = Object.assign(new Error("getaddrinfo ENOTFOUND"), { naoEnviado: true });
  const c = cofre();
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: governo([e]).enviar, guardar: c.guardar });
  assert.equal(r.erro, e); assert.equal(r.tentativas[0].resultado, "nao_enviada"); assert.ok(c.arquivos.has(r.tentativas[0].arquivo));
});

test("Tempo esgotado: tentativa registrada como sem resposta (situação incerta), sem reenvio", async () => {
  const e = Object.assign(new Error("O Emissor Nacional não respondeu a tempo."), { code: "TIMEOUT" });
  const g = governo([e, { autorizada: true }]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar });
  assert.equal(g.recebidos.length, 1); assert.equal(r.tentativas[0].resultado, "sem_resposta");
});

test("Falha numa tentativa de reenvio preserva o histórico das anteriores", async () => {
  const e = Object.assign(new Error("ECONNRESET"), {});
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: governo([{ autorizada: false, erros: [E0314] }, e]).enviar, guardar: cofre().guardar });
  assert.deepEqual(r.tentativas.map((t) => t.resultado), ["rejeitada", "sem_resposta"]);
  assert.deepEqual(r.tentativas[0].erros, [E0314]);
});

// ---------- confirmação ----------
const hash = (dados = DADOS, emp = EMP) => envio.hashConteudoDps(emp, dados, { tpAmb: 1, ...OPC(1) });

test("Impressão digital: igual para os mesmos dados, diferente se dados ou empresa mudarem", () => {
  assert.equal(hash(), hash());
  assert.notEqual(hash(), hash({ ...DADOS, valor: 1622 }));
  assert.notEqual(hash(), hash({ ...DADOS, cTribMun: "002" }));
  assert.notEqual(hash(), hash({ ...DADOS, toma: { ...DADOS.toma, nome: "OUTRO" } }));
  assert.notEqual(hash(), hash(DADOS, { ...EMP, fone: "9100000000" }));
});

test("Confirmação: só vale com o mesmo id, uma vez, no prazo e com os mesmos dados", () => {
  const agora = new Date("2026-12-09T12:00:00Z");
  const p = envio.pedirConfirmacao({ hash: hash(), opc: OPC(1), cTribMun: "001", codigo: "E0314", mensagem: E0314, agora });
  assert.match(p.id, /^[0-9a-f-]{36}$/); assert.match(p.consequencias, /descrição nacional/);
  assert.equal(envio.validarConfirmacao(p, { id: p.id, hash: hash(), agora }), true);
  assert.throws(() => envio.validarConfirmacao(p, { id: "outro", hash: hash(), agora }), /Não há confirmação pendente/);
  assert.throws(() => envio.validarConfirmacao(p, { id: p.id, hash: hash({ ...DADOS, valor: 1 }), agora }), /mudaram/);
  assert.throws(() => envio.validarConfirmacao(p, { id: p.id, hash: hash(), agora: new Date(agora.getTime() + 31 * 60000) }), /venceu/);
  assert.throws(() => envio.validarConfirmacao({ ...p, usadoEm: agora.toISOString() }, { id: p.id, hash: hash(), agora }), /já foi usada/);
  assert.throws(() => envio.validarConfirmacao({ ...p, canceladoEm: agora.toISOString() }, { id: p.id, hash: hash(), agora }), /interrompida/);
  assert.throws(() => envio.validarConfirmacao(undefined, { id: p.id, hash: hash(), agora }), /Não há confirmação/);
});

// ---------- gravação (pasta temporária, dados reais nunca são tocados) ----------
function lojaTemp() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-teste-"));
  return { base, store: criarStore(base) };
}
const notaComPedido = (store) => {
  const p = envio.pedirConfirmacao({ hash: hash(), opc: OPC(1), cTribMun: "001", codigo: "E0314", mensagem: E0314 });
  store.salvarNota({ chave: "DPS1", tipo: "nfse", tpAmb: 1, serie: 1, numero: 10, status: "rejeitada", dados: DADOS, confirmacao: p });
  return p;
};

test("Duplo clique na confirmação: o segundo uso é recusado", () => {
  const { store } = lojaTemp();
  const p = notaComPedido(store);
  const validar = (n, ped) => envio.validarConfirmacao(ped, { id: p.id, hash: hash() });
  const n = store.decidirConfirmacao(p.id, "usar", validar);
  assert.ok(n.confirmacao.usadoEm); assert.match(n.confirmacao.usadoPor, / em /);
  assert.throws(() => store.decidirConfirmacao(p.id, "usar", validar), /já foi usada/);
  assert.ok(store.nota("DPS1").confirmacao.usadoEm); // decisão e momento gravados
});

test("Cancelar interrompe: depois de cancelada, a confirmação não pode ser usada e o histórico fica", () => {
  const { store } = lojaTemp();
  const p = notaComPedido(store);
  store.decidirConfirmacao(p.id, "cancelar", () => {}, { motivoCancelamento: "interrompida" });
  const n = store.nota("DPS1");
  assert.ok(n.confirmacao.canceladoEm); assert.equal(n.motivoCancelamento, "interrompida"); assert.equal(n.status, "rejeitada"); assert.deepEqual(n.dados, DADOS);
  assert.throws(() => store.decidirConfirmacao(p.id, "usar", (x, ped) => envio.validarConfirmacao(ped, { id: p.id, hash: hash() })), /interrompida/);
});

test("Concorrência: dois processos confirmando ao mesmo tempo, só um consegue", async () => {
  const { base, store } = lojaTemp();
  const p = notaComPedido(store);
  const filho = path.join(AQUI, "ajuda-confirmar.mjs");
  const roda = () => new Promise((ok) => {
    const c = spawn(process.execPath, [filho, base, p.id, hash()], { stdio: ["ignore", "pipe", "pipe"] });
    let s = ""; c.stdout.on("data", (d) => (s += d)); c.on("close", () => ok(s.trim()));
  });
  const res = await Promise.all([roda(), roda(), roda()]);
  assert.equal(res.filter((x) => x === "ok").length, 1, res.join(" | "));
  assert.equal(res.filter((x) => /já foi usada/.test(x)).length, 2, res.join(" | "));
});

test("Tentativas gravadas não são regravadas e entram no manifesto com SHA-256", () => {
  const { store } = lojaTemp();
  const reg = { chave: "DPS2", tipo: "nfse", tpAmb: 2, competencia: "2026-12", dhEmi: "2026-12-09T10:00:00-03:00" };
  const f1 = store.salvarXml(reg, "dps-tentativa-20261209-1", "<a/>");
  const f2 = store.salvarXml(reg, "dps-tentativa-20261209-2", "<b/>");
  const f3 = store.salvarXml(reg, "dps-tentativa-20261209-1", "<c/>"); // mesmo nome, outro conteúdo: vira outro arquivo
  assert.notEqual(f1, f3);
  assert.equal(fs.readFileSync(f1, "utf8"), "<a/>"); assert.equal(fs.readFileSync(f2, "utf8"), "<b/>");
  const man = store.manifesto(reg);
  assert.equal(Object.keys(man).length, 3);
  for (const [nome, m] of Object.entries(man)) {
    const buf = fs.readFileSync(path.join(store.pastaNota(reg), nome));
    assert.equal(m.sha256, crypto.createHash("sha256").update(buf).digest("hex"));
  }
});

test("Reinício no meio do envio: nota pendente bloqueia nova emissão até consultar", () => {
  const { store } = lojaTemp();
  const montarReg = (numero, serie) => ({ chave: "DPS" + numero, tipo: "nfse", tpAmb: 2, serie, numero });
  const { reg } = store.reservar("nfse", 2, montarReg);
  assert.equal(reg.status, "pendente");
  assert.ok(store.reservar("nfse", 2, montarReg).ocupada);                // enviando agora (outra aba ou computador): espera
  store.salvarNota({ chave: reg.chave, enviandoDesde: "2026-01-01T00:00:00Z" }); // o programa fechou no meio
  assert.throws(() => store.reservar("nfse", 2, montarReg), /situação incerta/);
});

// ---------- XSD ----------
let temXmllint = true;
try { execFileSync("xmllint", ["--version"], { stdio: "ignore" }); } catch { temXmllint = false; }
const XSD = path.join(AQUI, "..", "scripts", "xsd");
function valida(xml, pasta, versao) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "dps-")), "dps.xml");
  fs.writeFileSync(f, '<?xml version="1.0" encoding="UTF-8"?>' + xml);
  try { execFileSync("xmllint", ["--noout", "--schema", path.join(XSD, pasta, `DPS_v${versao}.xsd`), f], { stdio: "pipe" }); return true; }
  catch (e) { return String(e.stderr).split("\n").find((l) => /error/.test(l)) || "inválido"; }
}
for (const [pasta, versao, leiaute] of [["1.02-acbr", "1.02", "20261124"], ["1.01-20261124", "1.01", "20261124"], ["1.01-20261020", "1.01", "20261020"]]) {
  test(`XSD ${pasta}: DPS com e sem código municipal, telefone e e-mail`, { skip: !temXmllint && "xmllint não instalado" }, () => {
    for (const semCTribMun of [false, true]) {
      const { xml } = montarDps(EMP, DADOS, { tpAmb: 2, serie: 1, nDPS: 10, versao, leiaute, semCTribMun });
      assert.equal(valida(xml, pasta, versao), true, `${pasta} semCTribMun=${semCTribMun}`);
      assert.equal(/<cTribMun>001<\/cTribMun><cNBS>/.test(xml), !semCTribMun);
      assert.match(xml, /<prest><CNPJ>11343899000161<\/CNPJ><IM>123456<\/IM><fone>9132428603<\/fone><email>BELEM@BLOISEOLIVEIRA.COM.BR<\/email>/);
    }
  });
}
test("XSD: leiaute trocado não passa no esquema da outra data", { skip: !temXmllint && "xmllint não instalado" }, () => {
  const { xml } = montarDps(EMP, DADOS, { tpAmb: 1, serie: 1, nDPS: 10, versao: "1.01", leiaute: "20261020" });
  assert.notEqual(valida(xml, "1.01-20261124", "1.01"), true);
});
