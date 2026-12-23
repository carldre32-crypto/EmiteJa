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
import { emitir, montarDps, usarSimulado } from "../src/nfse.js";
import http from "node:http";
import forge from "node-forge";
import { criarStore } from "../src/store.js";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const EMP = { cnpj: "11343899000161", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", opSimpNac: 3, regApTribSN: 1, im: "123456", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR",
  cTribNac: "171901", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, cTribMun: "001", cNBS: "113022100", competencia: "2026-12-08",
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" } };
const OPC = (tpAmb) => ({ versao: tpAmb === 2 ? "1.02" : "1.01", leiaute: "20261124", semIm: false });
const E0314 = "E0314 · Código de tributação municipal não cadastrado para o município";

// Simula o Emissor Nacional: cada chamada devolve a próxima resposta da lista; guarda o XML recebido.
function governo(respostas) {
  const recebidos = [];
  const enviar = async (xml, antes) => {
    antes("<assinado>" + xml + "</assinado>"); // como nfse.emitir: grava e só depois transmite
    recebidos.push(xml);
    const r = respostas.shift();
    if (r instanceof Error) throw r;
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
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: c.guardar, registrar() {} });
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
  const r = await envio.enviarComTentativas({ opc: OPC(1), tpAmb: 1, emp: EMP, dados: DADOS, montar: montar(1), enviar: g.enviar, guardar: c.guardar, registrar() {} });
  assert.equal(g.recebidos.length, 1);
  assert.equal(r.parar.parar, "E0314"); assert.equal(r.parar.cTribMun, "001"); assert.match(r.parar.mensagem, /E0314/);
  assert.equal(r.tentativas.length, 1); assert.equal(r.tentativas[0].resultado, "rejeitada");
  assert.deepEqual(envio.avisosDeEnvio(r.tentativas, 1, "001"), []);
});

test("Produção com confirmação: a tentativa já sai sem o código e registra a confirmação como motivo", async () => {
  const g = governo([{ autorizada: true, chave: "X" }]);
  const r = await envio.enviarComTentativas({ opc: { ...OPC(1), semCTribMun: true, confirmacao: "id" }, tpAmb: 1, emp: EMP, dados: DADOS, montar: montar(1), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
  assert.doesNotMatch(g.recebidos[0], /<cTribMun>/);
  assert.equal(r.tentativas[0].retirado, "cTribMun"); assert.match(r.tentativas[0].motivoReenvio, /confirmado pelo usuário/);
  assert.match(envio.avisosDeEnvio(r.tentativas, 1, "001")[0], /confirmado pelo usuário/);
});

test("Recusas conhecidas: cada reenvio registra campo retirado e motivo; nenhum campo sai em silêncio", async () => {
  const g = governo([
    { autorizada: false, erros: ["E0120 · inscrição municipal"] },
    { autorizada: false, erros: ["E0730 · tpRetPisCofins inválido para PIS"] },
    { autorizada: true, chave: "X" },
  ]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
  assert.equal(r.tentativas.length, 3);
  assert.deepEqual(r.tentativas.map((t) => t.retirado), [null, "IM", "tribFed/piscofins"]);
  assert.doesNotMatch(g.recebidos[1], /<IM>/);
  assert.doesNotMatch(g.recebidos[2], /<piscofins>/);
  // Todo XML anterior a uma retirada continha o campo retirado.
  assert.match(g.recebidos[0], /<IM>123456<\/IM>/); assert.match(g.recebidos[1], /<piscofins>/);
  assert.equal(envio.avisosDeEnvio(r.tentativas, 2, "001").length, 2);
});

test("Recusa desconhecida: para na primeira, sem reenvio", async () => {
  const g = governo([{ autorizada: false, erros: ["E0999 · outra coisa"] }]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
  assert.equal(r.tentativas.length, 1); assert.equal(r.parar, undefined); assert.equal(r.r.autorizada, false);
});

test("Falha de conexão: tentativa registrada como não enviada, com o XML guardado", async () => {
  const e = Object.assign(new Error("getaddrinfo ENOTFOUND"), { naoEnviado: true });
  const c = cofre();
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: governo([e]).enviar, guardar: c.guardar, registrar() {} });
  assert.equal(r.erro, e); assert.equal(r.tentativas[0].resultado, "nao_enviada"); assert.ok(c.arquivos.has(r.tentativas[0].arquivo));
});

test("Tempo esgotado: tentativa registrada como sem resposta (situação incerta), sem reenvio", async () => {
  const e = Object.assign(new Error("O Emissor Nacional não respondeu a tempo."), { code: "TIMEOUT" });
  const g = governo([e, { autorizada: true }]);
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
  assert.equal(g.recebidos.length, 1); assert.equal(r.tentativas[0].resultado, "sem_resposta");
});

test("Falha numa tentativa de reenvio preserva o histórico das anteriores", async () => {
  const e = Object.assign(new Error("ECONNRESET"), {});
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2), enviar: governo([{ autorizada: false, erros: [E0314] }, e]).enviar, guardar: cofre().guardar, registrar() {} });
  assert.deepEqual(r.tentativas.map((t) => t.resultado), ["rejeitada", "sem_resposta"]);
  assert.deepEqual(r.tentativas[0].erros, [E0314]);
});

// ---------- confirmação ----------
// Pedido como o servidor monta: a partir do XML da tentativa recusada e das opções usadas nela.
const OPC_PROD = { ...OPC(1), semPisCofins: false };
const xmlRecusado = (emp = EMP, dados = DADOS, opc = OPC_PROD, extra = {}) => montarDps(emp, dados, { tpAmb: 1, serie: 1, nDPS: 37, agora: new Date("2026-12-09T15:00:00Z"), ...opc, ...extra }).xml;
const pedido = (agora = new Date(), opc = OPC_PROD) => envio.pedirConfirmacao({ xmlRecusado: xmlRecusado(EMP, DADOS, opc), opc, tpAmb: 1, cTribMun: "001", codigo: "E0314", mensagem: E0314, agora });
const hashAgora = (p, emp = EMP, dados = DADOS, params = p.params) => envio.hashConteudoDps(emp, dados, params);

test("Pedido guarda todos os parâmetros da tentativa recusada", () => {
  const p = pedido(new Date(), { ...OPC_PROD, leiaute: "20261020", semIm: true, semPisCofins: true });
  assert.deepEqual(p.params, { tpAmb: 1, versao: "1.01", leiaute: "20261020", semIm: true, semPisCofins: true, subst: null, dCompet: "2026-12-08", serie: "1", nDPS: "37" });
  assert.equal(hashAgora(p), p.hash);                         // remontada com os mesmos parâmetros: mesma impressão digital
});

test("Impressão digital ignora só número, série e data de emissão", () => {
  const base = envio.hashDps(xmlRecusado());
  assert.equal(envio.hashDps(xmlRecusado(EMP, DADOS, OPC_PROD, { nDPS: 99, serie: 7, agora: new Date("2027-01-02T10:00:00Z") })), base);
  // competência fora dos dados: vale a que foi mandada na DPS recusada, guardada no pedido
  const semComp = { ...DADOS, competencia: undefined };
  const p = envio.pedirConfirmacao({ xmlRecusado: xmlRecusado(), opc: OPC_PROD, tpAmb: 1, cTribMun: "001", codigo: "E0314", mensagem: E0314 });
  assert.equal(p.params.dCompet, "2026-12-08");
  assert.equal(hashAgora(p, EMP, semComp), p.hash);
});

const MUDANCAS = {
  "versão": (p) => [EMP, DADOS, { ...p.params, versao: "1.02" }],
  "leiaute": (p) => [EMP, DADOS, { ...p.params, leiaute: "20261020" }],
  "inscrição municipal (número)": (p) => [{ ...EMP, im: "999999" }, DADOS, p.params],
  "inscrição municipal (deixar de mandar)": (p) => [EMP, DADOS, { ...p.params, semIm: true }],
  "prestador: telefone": (p) => [{ ...EMP, fone: "9100000000" }, DADOS, p.params],
  "prestador: e-mail": (p) => [{ ...EMP, email: "outro@x.com" }, DADOS, p.params],
  "prestador: regime": (p) => [{ ...EMP, regApTribSN: 2, regEspTrib: "0" }, DADOS, p.params],
  "tomador: nome": (p) => [EMP, { ...DADOS, toma: { ...DADOS.toma, nome: "OUTRO" } }, p.params],
  "tomador: documento": (p) => [EMP, { ...DADOS, toma: { ...DADOS.toma, doc: "11222333000181" } }, p.params],
  "tomador: endereço": (p) => [EMP, { ...DADOS, toma: { ...DADOS.toma, numero: "1" } }, p.params],
  "serviço: valor": (p) => [EMP, { ...DADOS, retencao: 1, valor: 1622 }, p.params],
  "serviço: descrição": (p) => [EMP, { ...DADOS, descricao: "OUTRO SERVICO" }, p.params],
  "serviço: código municipal": (p) => [EMP, { ...DADOS, cTribMun: "002" }, p.params],
  "serviço: código nacional": (p) => [EMP, { ...DADOS, cTribNac: "171902" }, p.params],
  "tributação: retenção do ISS": (p) => [EMP, { ...DADOS, retencao: 2, aliquota: 5 }, p.params],
  "tributação: IBS/CBS": (p) => [EMP, { ...DADOS, ibsCbs: { cst: "000", cClassTrib: "000001", cIndOp: "100301" } }, p.params],
  "competência": (p) => [EMP, DADOS, { ...p.params, dCompet: "2027-01-01" }],
  "opção de serialização: sem PIS/COFINS": (p) => [EMP, DADOS, { ...p.params, semPisCofins: true }],
};
for (const [nome, muda] of Object.entries(MUDANCAS)) {
  test(`Confirmação invalidada se mudar ${nome}`, () => {
    const p = pedido();
    const h = envio.hashConteudoDps(...muda(p));
    assert.notEqual(h, p.hash);
    assert.throws(() => envio.reservarConfirmacao(p, { id: p.id, hash: h }), /mudaram/);
  });
}

test("Ciclo de vida: pendente, reservada, transmissão iniciada, consumida; cancelada; expirada", () => {
  const t0 = new Date("2026-12-09T12:00:00Z"), min = (m) => new Date(t0.getTime() + m * 60000);
  let p = pedido(t0);
  assert.equal(envio.estadoConfirmacao(p, t0), "pendente");
  p = { ...p, ...envio.reservarConfirmacao(p, { id: p.id, hash: hashAgora(p), agora: t0 }) };
  assert.equal(envio.estadoConfirmacao(p, min(1)), "reservada");
  assert.throws(() => envio.reservarConfirmacao(p, { id: p.id, hash: hashAgora(p), agora: min(1) }), /sendo usada/); // duplo clique
  // reserva de programa que fechou antes de transmitir: depois de 3 minutos volta a valer
  assert.equal(envio.estadoConfirmacao(p, min(4)), "pendente");
  // falha local antes da transmissão: a reserva é desfeita e pode confirmar de novo
  const liberado = { ...p, ...envio.liberarConfirmacao("sem certificado", min(1)) };
  assert.equal(envio.estadoConfirmacao(liberado, min(1)), "pendente");
  assert.equal(liberado.ultimaFalhaLocal.motivo, "sem certificado");
  const trans = { ...p, ...envio.iniciarTransmissao("DPSNOVA", min(1)) };
  assert.equal(envio.estadoConfirmacao(trans, min(10)), "transmissao_iniciada");               // nunca volta sozinho
  assert.throws(() => envio.reservarConfirmacao(trans, { id: p.id, hash: hashAgora(p), agora: min(10) }), /Não reenvie/);
  assert.throws(() => envio.cancelarPedido(trans, { id: p.id, agora: min(10) }), /Não reenvie/);
  const cons = { ...trans, ...envio.consumirConfirmacao({ status: "autorizada" }, min(2)) };
  assert.equal(envio.estadoConfirmacao(cons, min(2)), "consumida");
  assert.throws(() => envio.reservarConfirmacao(cons, { id: p.id, hash: hashAgora(p), agora: min(2) }), /já foi usada/);
  const p2 = pedido(t0); const c2 = { ...p2, ...envio.cancelarPedido(p2, { id: p2.id, agora: t0 }) };
  assert.equal(envio.estadoConfirmacao(c2, t0), "cancelada");
  assert.throws(() => envio.reservarConfirmacao(c2, { id: p2.id, hash: hashAgora(p2), agora: t0 }), /interrompida/);
  assert.equal(envio.estadoConfirmacao(p2, min(31)), "expirada");
  assert.throws(() => envio.reservarConfirmacao(p2, { id: p2.id, hash: hashAgora(p2), agora: min(31) }), /venceu/);
  assert.throws(() => envio.reservarConfirmacao(p2, { id: "outro", hash: hashAgora(p2), agora: t0 }), /Não há confirmação/);
  assert.equal(envio.pedidoParaTela(p2, t0).estado, "pendente");
});

test("Reenvio confirmado não faz outras mudanças automáticas: qualquer recusa para", async () => {
  const g = governo([{ autorizada: false, erros: ["E1235 · Falha no esquema: TVerNFSe 'versao'"] }, { autorizada: true }]);
  const r = await envio.enviarComTentativas({ opc: { ...OPC(1), semCTribMun: true, confirmacao: "id" }, tpAmb: 1, emp: EMP, dados: DADOS, montar: montar(1), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
  assert.equal(g.recebidos.length, 1); assert.equal(r.tentativas.length, 1); assert.equal(r.r.autorizada, false);
});

test("E1235 (versão ou leiaute) não troca nada sozinho: um envio só, nos dois ambientes", async () => {
  for (const tpAmb of [1, 2]) for (const erro of ["E1235 · Falha no esquema: TVerNFSe 'versao'", "E1235 · elemento indDest não esperado"]) {
    const g = governo([{ autorizada: false, erros: [erro] }, { autorizada: true }]);
    const r = await envio.enviarComTentativas({ opc: OPC(tpAmb), tpAmb, emp: EMP, dados: DADOS, montar: montar(tpAmb), enviar: g.enviar, guardar: cofre().guardar, registrar() {} });
    assert.equal(g.recebidos.length, 1, `${tpAmb} ${erro}`); assert.equal(r.r.autorizada, false);
    assert.equal(r.tentativas[0].endereco, tpAmb === 1 ? "https://sefin.nfse.gov.br/v2" : "https://sefin.producaorestrita.nfse.gov.br/SefinNacional");
  }
});

// ---------- gravação (pasta temporária, dados reais nunca são tocados) ----------
function lojaTemp() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-teste-"));
  return { base, store: criarStore(base) };
}
const notaComPedido = (store) => {
  const p = pedido();
  store.salvarNota({ chave: "DPS1", tipo: "nfse", tpAmb: 1, serie: 1, numero: 10, status: "rejeitada", dados: DADOS, confirmacao: p });
  return p;
};

test("Duplo clique: a segunda reserva é recusada enquanto a primeira está em andamento", () => {
  const { store } = lojaTemp();
  const p = notaComPedido(store);
  const reservar = (n, ped) => envio.reservarConfirmacao(ped, { id: p.id, hash: hashAgora(p), por: "teste" });
  const n = store.mudarConfirmacao(p.id, reservar);
  assert.ok(n.confirmacao.reservadaEm); assert.equal(n.confirmacao.reservadaPor, "teste");
  assert.throws(() => store.mudarConfirmacao(p.id, reservar), /sendo usada/);
  store.mudarConfirmacao(p.id, () => envio.iniciarTransmissao("DPSNOVA"));
  store.mudarConfirmacao(p.id, () => envio.consumirConfirmacao({ status: "autorizada" }));
  const g = store.nota("DPS1").confirmacao;
  assert.ok(g.reservadaEm && g.transmissaoIniciadaEm && g.consumidaEm); assert.equal(g.novaNota, "DPSNOVA"); // decisão e momentos gravados
  assert.throws(() => store.mudarConfirmacao(p.id, reservar), /já foi usada/);
});

test("Cancelar interrompe: depois de cancelada, a confirmação não pode ser usada e o histórico fica", () => {
  const { store } = lojaTemp();
  const p = notaComPedido(store);
  store.mudarConfirmacao(p.id, (n, ped) => envio.cancelarPedido(ped, { id: p.id }), { motivoCancelamento: "interrompida" });
  const n = store.nota("DPS1");
  assert.ok(n.confirmacao.canceladoEm); assert.equal(n.motivoCancelamento, "interrompida"); assert.equal(n.status, "rejeitada"); assert.deepEqual(n.dados, DADOS);
  assert.throws(() => store.mudarConfirmacao(p.id, (x, ped) => envio.reservarConfirmacao(ped, { id: p.id, hash: hashAgora(p) })), /interrompida/);
});

test("Concorrência: três processos confirmando ao mesmo tempo, só um consegue", async () => {
  const { base, store } = lojaTemp();
  const p = notaComPedido(store);
  const filho = path.join(AQUI, "ajuda-confirmar.mjs");
  const roda = () => new Promise((ok) => {
    const c = spawn(process.execPath, [filho, base, p.id, hashAgora(p)], { stdio: ["ignore", "pipe", "pipe"] });
    let s = ""; c.stdout.on("data", (d) => (s += d)); c.on("close", () => ok(s.trim()));
  });
  const res = await Promise.all([roda(), roda(), roda()]);
  assert.equal(res.filter((x) => x === "ok").length, 1, res.join(" | "));
  assert.equal(res.filter((x) => /sendo usada/.test(x)).length, 2, res.join(" | "));
});

const outroProcesso = (base, id, h, agora) => new Promise((ok) => {
  const c = spawn(process.execPath, [path.join(AQUI, "ajuda-confirmar.mjs"), base, id, h, ...(agora ? [agora.toISOString()] : [])], { stdio: ["ignore", "pipe", "pipe"] });
  let s = ""; c.stdout.on("data", (d) => (s += d)); c.on("close", () => ok(s.trim()));
});

test("Transmissão com mais de 3 minutos: a reserva não vence e outro processo não reutiliza a confirmação", async () => {
  const { base, store } = lojaTemp();
  const p = notaComPedido(store);
  const t0 = Date.now(), em = (min) => new Date(t0 + min * 60000);
  store.mudarConfirmacao(p.id, (n, ped) => envio.reservarConfirmacao(ped, { id: p.id, hash: hashAgora(p), agora: em(0) }));
  store.mudarConfirmacao(p.id, () => envio.iniciarTransmissao("DPSNOVA", em(0.5)));
  // o estado de transmissão já está no disco antes de qualquer operação de rede
  assert.ok(JSON.parse(fs.readFileSync(path.join(store.atual.pasta, "notas.json"), "utf8")).find((n) => n.chave === "DPS1").confirmacao.transmissaoIniciadaEm);
  for (const min of [4, 10, 60]) {
    assert.equal(envio.estadoConfirmacao(store.nota("DPS1").confirmacao, em(min)), "transmissao_iniciada");
    assert.match(await outroProcesso(base, p.id, hashAgora(p), em(min)), /Não reenvie/);
  }
  // comparação: só reservada (sem transmissão), depois de 4 minutos outro processo pode assumir
  const { base: b2, store: s2 } = lojaTemp();
  const p2 = notaComPedido(s2);
  s2.mudarConfirmacao(p2.id, (n, ped) => envio.reservarConfirmacao(ped, { id: p2.id, hash: hashAgora(p2), agora: em(0) }));
  assert.match(await outroProcesso(b2, p2.id, hashAgora(p2), em(1)), /sendo usada/);
  assert.equal(await outroProcesso(b2, p2.id, hashAgora(p2), em(4)), "ok");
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

test("dhEmi sai 5 minutos antes do relógio do PC (E0008), sem voltar para o dia anterior", () => {
  const dh = (iso) => montarDps(EMP, DADOS, { tpAmb: 2, serie: 1, nDPS: 1, agora: new Date(iso) }).xml.match(/<dhEmi>([^<]*)/)[1];
  assert.equal(dh("2026-12-17T19:16:00Z"), "2026-12-17T16:11:00-03:00");
  assert.equal(dh("2026-12-17T03:02:00Z"), "2026-12-17T00:00:00-03:00"); // 00:02 em Belém
});

test("O XML assinado e o registro da tentativa são gravados antes de cada transmissão, inclusive nos reenvios", async () => {
  const ordem = [], respostas = [{ autorizada: false, status: 400, erros: [E0314] }, { autorizada: true, chave: "X" }];
  const r = await envio.enviarComTentativas({ opc: OPC(2), tpAmb: 2, emp: EMP, dados: DADOS, montar: montar(2),
    enviar: async (xml, antes) => { antes("assinado"); ordem.push("transmitiu"); return respostas.shift(); },
    guardar: (n) => { ordem.push("gravou " + n); return `t-${n}.xml`; },
    registrar: (ts) => ordem.push("anotou " + ts.map((t) => `${t.arquivo}:${t.resultado}`).join(",")) });
  assert.equal(r.r.autorizada, true);
  assert.deepEqual(ordem, ["gravou 1", "anotou t-1.xml:enviando", "transmitiu", "gravou 2", "anotou t-1.xml:rejeitada,t-2.xml:enviando", "transmitiu"]);
});

test("Se a gravação falha, nfse.emitir não transmite nada e o erro diz que não foi enviado", async () => {
  const k = forge.pki.rsa.generateKeyPair(1024), c = forge.pki.createCertificate(); c.publicKey = k.publicKey; c.sign(k.privateKey, forge.md.sha256.create());
  const cert = { keyPem: forge.pki.privateKeyToPem(k.privateKey), certPem: forge.pki.certificateToPem(c), certB64: Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(c)).getBytes(), "binary").toString("base64") };
  let ligacoes = 0; const srv = http.createServer((q, s) => { ligacoes++; s.end("{}"); }); await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  usarSimulado({ origin: `http://127.0.0.1:${srv.address().port}` });
  try { await assert.rejects(emitir(2, montar(2)({ ...OPC(2) }).xml, cert, () => { throw new Error("ENOSPC: disco cheio"); }), (e) => e.naoEnviado === true && e.antesDeEnviar === true && /disco cheio/.test(e.message)); }
  finally { usarSimulado(null); srv.close(); }
  assert.equal(ligacoes, 0);
});
