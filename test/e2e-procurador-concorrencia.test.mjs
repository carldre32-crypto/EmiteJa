// Verificações pedidas depois do commit bd2bfdd: certificado do escritório (procuração) fora da validade, conferência
// logo antes de transmitir, cancelamento, senha lembrada; e duas emissões ao mesmo tempo com uma DPS de resultado
// indeterminado. Programa empacotado + Emissor Nacional FALSO no próprio computador. Nada sai para a internet.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import zlib from "node:zlib";
import forge from "node-forge";
import { chromium, CNPJ, pfxDeTeste, abrirPrograma, emitirConfirmandoIbsCbs } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const gov = { reqs: [], posts: [], notas: new Map(), modo: [], segurar: null, atrasoConsulta: 0 };
const responder = (res, st, corpo, tipo = "application/json") => { res.writeHead(st, { "Content-Type": tipo }); res.end(typeof corpo === "string" ? corpo : JSON.stringify(corpo)); };
const nfseXml = (chave, n, dps) => `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><cStat>100</cStat><dhProc>${new Date().toISOString()}</dhProc>${dps}</infNFSe></NFSe>`;
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

function falso() {
  return http.createServer((req, res) => {
    let c = ""; req.on("data", (d) => (c += d));
    req.on("end", async () => {
      gov.reqs.push(`${req.method} ${req.url}`);
      const amb = req.url.split("/")[1];
      if (req.method === "POST" && /\/nfse$/.test(req.url)) {
        const xml = zlib.gunzipSync(Buffer.from(JSON.parse(c).dpsXmlGZipB64, "base64")).toString("utf8");
        const id = amb + ":" + xml.match(/Id="([^"]+)"/)[1];
        gov.posts.push(id);
        if (gov.notas.has(id)) return responder(res, 400, { erros: [{ Codigo: "E0014", Descricao: "DPS já existe" }] });
        const n = gov.notas.size + 1;
        const chave = ("1501402" + "2" + CNPJ + String(n).padStart(13, "0") + "261200001TESTE").slice(0, 50).padEnd(50, "0");
        gov.notas.set(id, { chave, n, xml: nfseXml(chave, n, xml.replace(/^<\?xml[^>]*\?>/, "")) });
        if (gov.segurar) { const s = gov.segurar; gov.segurar = null; await s; }
        const modo = gov.modo.shift() || "ok";
        if (modo === "502") return responder(res, 502, "<html>502 Bad Gateway</html>", "text/html");
        return responder(res, 201, { chaveAcesso: chave, nfseXmlGZipB64: zlib.gzipSync(gov.notas.get(id).xml).toString("base64"), alertas: [] });
      }
      if (req.method === "POST" && /\/eventos$/.test(req.url)) return responder(res, 400, { erros: [{ Codigo: "E9999", Descricao: "cancelamento de teste recusado" }] });
      const mDps = req.method === "GET" && req.url.match(/\/dps\/(\d{42})$/); // como o /v2: Id só com os 42 números
      if (mDps) { if (gov.atrasoConsulta) await espera(gov.atrasoConsulta); const nt = gov.notas.get(amb + ":DPS" + mDps[1]); return nt ? responder(res, 200, { chaveAcesso: nt.chave }) : responder(res, 404, {}); }
      const mNfse = req.method === "GET" && req.url.match(/\/nfse\/([^/?]+)$/);
      if (mNfse) { const nt = [...gov.notas.values()].find((x) => x.chave === mNfse[1]); return nt ? responder(res, 200, { nfseXmlGZipB64: zlib.gzipSync(nt.xml).toString("base64") }) : responder(res, 404, {}); }
      responder(res, 404, {});
    });
  });
}

const DIA = 86400000;
const pfxCpf = (de, ate, senha = "esc") => { // e-CPF do escritório com validade escolhida
  const k = forge.pki.rsa.generateKeyPair(1024), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "09"; c.validity.notBefore = de; c.validity.notAfter = ate;
  const nome = [{ name: "commonName", value: "CONTADOR DO ESCRITORIO:12345678909" }]; c.setSubject(nome); c.setIssuer(nome); c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], senha, { algorithm: "3des" })).getBytes(), "binary").toString("base64");
};
const TOMA = { doc: "11222333000181", nome: "TOMADOR DE TESTE LTDA", cMun: "1501402", cep: "66000000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" };
const ENV = { EMITEJA_DPAPI_FALSO: "1" }; // senha lembrada sem Windows: só vale com o modo de teste (abrirPrograma liga)
let srv, prog, api, BASE, ativa;
const emitir = (desc) => emitirConfirmandoIbsCbs(api, { empresa: ativa, tpAmb: 2, dados: { descricao: desc, retencao: 1, valor: 100, competencia: "2026-12-01", toma: TOMA } });
const geradas = () => gov.notas.size;
const procurador = (pfxBase64, extra = {}) => api("/api/procurador", { pfxBase64, senha: "esc", ...extra });

before(async () => {
  if (!chromium) return;
  srv = falso(); await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  ({ prog, api, BASE } = await abrirPrograma(srv, { env: ENV }));
  assert.ok((await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" })).ok);
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA A", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA A", numero: "1", bairro: "MARCO", cep: "66093675" } });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  const m = await api("/api/nfse/certificado", { modo: "procurador" }); assert.ok(m.ok, m.erro);
});
after(() => { prog?.kill(); srv?.close(); });
beforeEach(() => { gov.modo = []; gov.segurar = null; gov.atrasoConsulta = 0; });

test("Procuração: certificado do escritório válido emite; vencido e ainda não válido bloqueiam emissão e cancelamento sem transmitir", pular, async () => {
  const ok = await procurador(pfxCpf(new Date(Date.now() - DIA), new Date(Date.now() + 300 * DIA)));
  assert.ok(ok.ok, ok.erro); assert.equal(ok.procurador.problema, null);
  const r = await emitir("SERVICO COM PROCURACAO");
  assert.equal(r.status, "autorizada", r.erro || r.motivo); assert.ok(r.procurador, "nota marca o certificado do escritório");
  for (const [nome, de, ate, re] of [["vencido", -400, -2, /venceu em/], ["futuro", 2, 400, /só começa a valer/]]) {
    const a = await procurador(pfxCpf(new Date(Date.now() + de * DIA), new Date(Date.now() + ate * DIA)));
    assert.ok(a.ok, a.erro); assert.match(a.procurador.problema, re);
    const antes = gov.reqs.length;
    const e = await emitir(`SERVICO PROCURACAO ${nome}`);
    assert.equal(e.ok, false); assert.match(e.erro, re); assert.doesNotMatch(e.erro, /senha/i);
    const c = await api("/api/nfe/cancelar", { chave: r.chave, motivo: 1, justificativa: "Cancelamento de teste da procuração", confirmarProducao: true });
    assert.equal(c.ok, false); assert.match(c.erro, re);
    assert.equal(gov.reqs.length, antes, `nada saiu para o Emissor Nacional com certificado do escritório ${nome}`);
  }
  // com o certificado do escritório válido de novo, o pedido de cancelamento sai (o falso recusa: a nota fica como está)
  await procurador(pfxCpf(new Date(Date.now() - DIA), new Date(Date.now() + 300 * DIA)));
  const c = await api("/api/nfe/cancelar", { chave: r.chave, motivo: 1, justificativa: "Cancelamento de teste da procuração", confirmarProducao: true });
  assert.equal(c.ok, false); assert.match(c.erro, /recusou o cancelamento/);
  assert.ok(gov.reqs.some((x) => /^POST .*\/eventos$/.test(x)));
});

test("Procuração: a validade é conferida de novo logo antes de transmitir (vence enquanto a emissão espera)", pular, async () => {
  const a = await procurador(pfxCpf(new Date(Date.now() - DIA), new Date(Date.now() + 4000)));
  assert.ok(a.ok, a.erro); assert.equal(a.procurador.problema, null);
  let soltar; gov.segurar = new Promise((ok) => (soltar = ok));
  const p1 = emitir("SERVICO ENVIADO ANTES DE VENCER");      // transmite e fica esperando a resposta
  await espera(700);
  const p2 = emitir("SERVICO QUE ESPERA A VEZ");              // passa a conferência inicial e espera a nota 1
  await espera(5000); soltar();                                // o certificado do escritório venceu enquanto isso
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.status, "autorizada", r1.erro || r1.motivo);
  assert.equal(r2.status, "nao_enviada", r2.erro || r2.motivo); assert.match(r2.motivo, /venceu em.*não foi enviada/);
  assert.equal(gov.posts.length, geradas(), "só a primeira DPS saiu");
  await procurador(pfxCpf(new Date(Date.now() - DIA), new Date(Date.now() + 300 * DIA)));
});

test("Procuração: senha lembrada abre o certificado vencido ao reabrir o programa, mas a emissão continua bloqueada", pular, async () => {
  const a = await procurador(pfxCpf(new Date(Date.now() - 400 * DIA), new Date(Date.now() - 2 * DIA)), { lembrar: true });
  assert.ok(a.ok, a.erro); assert.equal(a.procurador.lembrada, true);
  prog.kill(); await espera(300);
  ({ prog, api } = await abrirPrograma(srv, { base: BASE, env: ENV }));
  let est; for (let i = 0; i < 50; i++) { est = await api("/api/estado"); if (!est.procurador.abrindoSalvas && est.procurador.aberto) break; await espera(100); }
  assert.equal(est.procurador.aberto, true, "abriu sozinho com a senha lembrada"); assert.match(est.procurador.problema, /venceu em/);
  assert.ok((await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" })).ok);
  const antes = gov.reqs.length;
  const e = await emitir("SERVICO SENHA LEMBRADA");
  assert.equal(e.ok, false); assert.match(e.erro, /venceu em/); assert.equal(gov.reqs.length, antes);
  const v = await procurador(pfxCpf(new Date(Date.now() - DIA), new Date(Date.now() + 300 * DIA)), { lembrar: false });
  assert.ok(v.ok, v.erro); assert.equal(v.procurador.lembrada, false);
});

test("Duas emissões ao mesmo tempo com DPS de resultado indeterminado: nenhuma passa, nenhuma NFS-e nova", pular, async () => {
  gov.modo = ["502"];
  const r0 = await emitir("SERVICO INDETERMINADO");
  assert.equal(r0.status, "pendente", r0.erro || r0.motivo);
  const postsAntes = gov.posts.length, geradasAntes = geradas(), reqsAntes = gov.reqs.length;
  gov.atrasoConsulta = 1500; // a consulta demora: a segunda requisição chega enquanto a primeira consulta
  const [a, b] = await Promise.all([emitir("SERVICO INDETERMINADO"), emitir("SERVICO INDETERMINADO")]);
  for (const r of [a, b]) { assert.equal(r.ok, false, JSON.stringify(r)); assert.match(r.erro, /Nenhuma nota nova foi enviada/); }
  assert.equal(gov.posts.length, postsAntes, "nenhuma DPS nova transmitida");
  assert.equal(geradas(), geradasAntes, "nenhuma NFS-e nova gerada");
  assert.equal(gov.reqs.slice(reqsAntes).filter((x) => x.startsWith("GET") && x.includes("/dps/")).length, 1, "só uma consulta: a outra esperou a trava");
  // depois disso, uma emissão nova (outra operação) sai normalmente, com o número seguinte
  const n = await emitir("OUTRA OPERACAO");
  assert.equal(n.status, "autorizada", n.erro || n.motivo); assert.equal(n.numero, r0.numero + 1);
  assert.ok(!fs.readdirSync(BASE, { recursive: true }).map(String).some((f) => f.includes(".trava-emissao")), "trava solta");
});
