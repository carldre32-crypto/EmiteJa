// Rotas do Sefin usadas com o /v2: eventos por tipo/sequência e consulta da DPS com o Id só em números. Servidor local.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import * as nfse from "../src/nfse.js";

async function sefin(rotas) {
  const urls = [];
  const srv = http.createServer((req, res) => {
    urls.push(req.url);
    const [st, corpo] = rotas(req.url) || [404, null];
    res.writeHead(st, { "Content-Type": corpo === null ? "text/html" : "application/json" }); res.end(corpo === null ? "<html>404</html>" : JSON.stringify(corpo));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  nfse.usarSimulado({ origin: `http://127.0.0.1:${srv.address().port}` });
  return { urls, fechar: () => { nfse.usarSimulado(null); srv.close(); } };
}
const CHAVE = "1".repeat(50), cert = {};
const gz = (s) => zlib.gzipSync(s).toString("base64");

test("Eventos: consulta cada tipo em /eventos/{tipo}/1; 404 em JSON = não registrado", async () => {
  const s = await sefin((u) => (u.endsWith("/105102/1") ? [200, { eventoXmlGZipB64: gz("<evento><nSeqEvento>1</nSeqEvento><e105102/></evento>") }] : [404, { tipoAmbiente: 1 }]));
  try {
    const evs = await nfse.consultarEventos(1, CHAVE, cert);
    assert.deepEqual(evs.map((e) => e.tipo), ["105102"]);
    assert.deepEqual(s.urls, nfse.EVENTOS_DE_SITUACAO.map((t) => `/1/nfse/${CHAVE}/eventos/${t}/1`));
  } finally { s.fechar(); }
});

test("Eventos: 404 sem JSON ou 5xx não vira 'sem eventos'", async () => {
  for (const r of [[404, null], [502, {}]]) {
    const s = await sefin(() => r);
    try { await assert.rejects(nfse.consultarEventos(2, CHAVE, cert), /Consulta do evento/); } finally { s.fechar(); }
  }
});

test("DPS: consulta com o Id só em números (o /v2 recusa o prefixo DPS com E2400)", async () => {
  const id = "DPS" + "1".repeat(42);
  const s = await sefin((u) => (/\/dps\/\d{42}$/.test(u) ? [404, { erro: { codigo: "E2404" } }] : [400, { erro: { codigo: "E2400" } }]));
  try { assert.deepEqual(await nfse.consultarDps(1, id, cert), { encontrada: false }); assert.equal(s.urls[0], `/1/dps/${"1".repeat(42)}`); }
  finally { s.fechar(); }
});

test("Produção: endereço /v2 e versão 1.02; Simples no regime regular do IBS/CBS bloqueado nos dois ambientes a partir de 2027", () => {
  assert.equal(nfse.SEFIN[1], "https://sefin.nfse.gov.br/v2");
  assert.equal(nfse.versaoPadrao(1), "1.02"); assert.equal(nfse.leiautePadrao(1), "20261124");
  const emp = { cnpj: "11343899000161", crt: 1, cMun: "1501402", pTotTribSN: "0", opSimpNac: 3, cTribNac: "171901", regIbsCbs: 3, regIbsCbsDesde: "2026-01" };
  const d = { descricao: "SERVICO", retencao: 1, valor: 100, competencia: "2026-12-01" };
  for (const tpAmb of [1, 2]) {
    assert.doesNotMatch(nfse.montarDps(emp, d, { tpAmb, serie: 1, nDPS: 1 }).xml, /regApIBSCBSSN/);   // em 2026 a opção não tem efeito
    assert.throws(() => nfse.montarDps(emp, { ...d, competencia: "2027-01-01" }, { tpAmb, serie: 1, nDPS: 1 }), /regApIBSCBSSN.*Release 4/);
  }
});

test("Cancelamento: 5xx ou página HTML é resultado indeterminado (sem 'recusado'); recusa com erros do Sefin continua recusa", async () => {
  const { pfxDeTeste } = await import("./e2e-comum.mjs");
  const { abrirCertificado } = await import("../src/sefaz.js");
  const c = abrirCertificado(Buffer.from(pfxDeTeste(), "base64"), "teste");
  const dados = { autor: "11343899000161", chave: CHAVE, cMotivo: 1, xMotivo: "TESTE DE CANCELAMENTO", versao: "1.02" };
  for (const r of [[502, {}], [404, null]]) {
    const s = await sefin(() => r);
    try { await assert.rejects(nfse.cancelar(2, dados, c), (e) => e.indeterminado === true); } finally { s.fechar(); }
  }
  const s = await sefin(() => [400, { erro: { codigo: "E0840", descricao: "recusado" } }]);
  try { assert.equal((await nfse.cancelar(2, dados, c)).cancelada, false); } finally { s.fechar(); }
});

test("Release 4 (regApIBSCBSSN e cAtvSN): desligada até sair o XSD oficial; ligada, vai conforme o cadastro e nada é presumido", () => {
  const emp = { cnpj: "11343899000161", crt: 1, cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", regIbsCbs: "1", cAtvSN: "7", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0" };
  const d = { descricao: "SERVICO", retencao: 1, valor: 100, competencia: "2027-03-01" };
  const xml = (e, tpAmb, release4, n = {}) => nfse.montarDps({ ...emp, ...e }, { ...d, ...n }, { tpAmb, serie: 1, nDPS: 1, ...(release4 ? { release4 } : {}) }).xml;
  assert.equal(nfse.RELEASE_4, false);
  for (const amb of [1, 2]) {
    assert.doesNotMatch(xml({}, amb), /regApIBSCBSSN|cAtvSN/);
    assert.match(xml({}, amb, true), /<regApTribSN>1<\/regApTribSN><regApIBSCBSSN>1<\/regApIBSCBSSN><regEspTrib>/);
    assert.match(xml({}, amb, true), /<cNBS>113022100<\/cNBS><cAtvSN>07<\/cAtvSN><xDescServ>/);
    for (const r of ["2", "3"]) assert.match(xml({ regIbsCbs: r }, amb, true), new RegExp(`<regApIBSCBSSN>${r}<`));
    for (const crt of [3, 4]) assert.doesNotMatch(xml({ crt, cAtvSN: "" }, amb, true), /regApIBSCBSSN|cAtvSN/);
  }
  assert.match(xml({}, 2, true, { cAtvSN: "9" }), /<cAtvSN>09</); // a do serviço manda
  assert.throws(() => xml({ cAtvSN: "" }, 2, true), /Falta a atividade/);
  assert.throws(() => xml({ regIbsCbs: "" }, 2, true), /não presume o Simples puro/);
  assert.throws(() => xml({ cAtvSN: "15" }, 2, true), /não existe/);
  // Pares obrigatórios do Anexo VI: 16.01 = 10; 99.04.01 = 11; 7.02 e 7.05 = 12 ou 13.
  for (const [cod, ok] of [["160101", [10]], ["990401", [11]], ["070201", [12, 13]], ["070501", [12, 13]], ["171901", [7, 8, 9, 14, 90]]])
    for (const a of [7, 8, 9, 10, 11, 12, 13, 14, 90]) {
      const f = () => xml({ cTribNac: cod, cAtvSN: a }, 2, true);
      if (ok.includes(a)) assert.ok(f(), `${cod} ${a}`); else assert.throws(f, /não combina/, `${cod} ${a}`);
    }
});
