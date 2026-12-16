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

test("Produção: endereço /v2 e versão 1.02; Simples no regime regular do IBS/CBS bloqueado só em produção", () => {
  assert.equal(nfse.SEFIN[1], "https://sefin.nfse.gov.br/v2");
  assert.equal(nfse.versaoPadrao(1), "1.02"); assert.equal(nfse.leiautePadrao(1), "20261124");
  const emp = { cnpj: "11343899000161", crt: 1, opSimpNac: 3, cTribNac: "171901", regIbsCbs: 3, regIbsCbsDesde: "2026-01" };
  const d = { descricao: "SERVICO", valor: 100, competencia: "2026-12-01" };
  assert.throws(() => nfse.montarDps(emp, d, { tpAmb: 1, serie: 1, nDPS: 1 }), /regApIBSCBSSN/);
  assert.match(nfse.montarDps(emp, d, { tpAmb: 2, serie: 1, nDPS: 1 }).xml, /<regApIBSCBSSN>3</);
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
