// Validação operacional (10/12/2026): nunca duas NFS-e para a mesma operação, certificado vencido bloqueado e troca de
// versão da produção só com confirmação. Programa empacotado + Emissor Nacional FALSO no próprio computador.
// O falso guarda as DPS que "viraram nota" (por Id) e sabe responder a consulta da DPS e da NFS-e.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import forge from "node-forge";
import { chromium, CNPJ, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const gov = { posts: [], notas: new Map(), modo: [], externos: false };
const nfseXml = (chave, n, dps) => `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><cStat>100</cStat><dhProc>${new Date().toISOString()}</dhProc>${dps}</infNFSe></NFSe>`;
const responder = (res, st, corpo, tipo = "application/json") => { res.writeHead(st, { "Content-Type": tipo }); res.end(typeof corpo === "string" ? corpo : JSON.stringify(corpo)); };

function falso() {
  return http.createServer((req, res) => {
    let c = ""; req.on("data", (d) => (c += d));
    req.on("end", () => {
      if (req.method === "POST" && /\/nfse$/.test(req.url)) {
        const xml = zlib.gunzipSync(Buffer.from(JSON.parse(c).dpsXmlGZipB64, "base64")).toString("utf8");
        const id = req.url.split("/")[1] + ":" + xml.match(/Id="([^"]+)"/)[1], versao = (xml.match(/<DPS[^>]*versao="([^"]+)"/) || [])[1];
        gov.posts.push({ id, versao, url: req.url });
        const modo = gov.modo.shift() || "ok";
        if (modo === "versao") return responder(res, 400, { erros: [{ Codigo: "E1235", Descricao: "Falha no esquema XML", Complemento: "The 'versao' attribute is invalid - TVerNFSe" }] });
        if (gov.notas.has(id) || gov.externos) { gov.externos = false; gov.notas.set(id, gov.notas.get(id) || { externa: true }); return responder(res, 400, { erros: [{ Codigo: "E0014", Descricao: "DPS já existe para esta série e número" }] }); }
        const n = gov.notas.size + 1;
        const chave = ("1501402" + "2" + CNPJ + String(n).padStart(13, "0") + "261200001TESTE").slice(0, 50).padEnd(50, "0");
        const dps = xml.replace(/^<\?xml[^>]*\?>/, "");
        gov.notas.set(id, { chave, n, xml: nfseXml(chave, n, dps) }); // o governo GEROU a nota, qualquer que seja a resposta abaixo
        if (modo === "502") return responder(res, 502, "<html><body><h1>502 Bad Gateway</h1></body></html>", "text/html");
        if (modo === "html") return responder(res, 200, "<html><body>Aguarde...</body></html>", "text/html");
        return responder(res, 201, { chaveAcesso: chave, nfseXmlGZipB64: zlib.gzipSync(gov.notas.get(id).xml).toString("base64"), alertas: [] });
      }
      const mDps = req.method === "GET" && req.url.match(/\/dps\/([^/?]+)$/);
      if (mDps) { const nt = gov.notas.get(req.url.split("/")[1] + ":" + mDps[1]); return nt && nt.chave ? responder(res, 200, { chaveAcesso: nt.chave }) : responder(res, 404, {}); }
      const mNfse = req.method === "GET" && req.url.match(/\/nfse\/([^/?]+)$/);
      if (mNfse) { const nt = [...gov.notas.values()].find((x) => x.chave === mNfse[1]); return nt ? responder(res, 200, { nfseXmlGZipB64: zlib.gzipSync(nt.xml).toString("base64") }) : responder(res, 404, {}); }
      responder(res, 404, {});
    });
  });
}

const TOMA = { doc: "11222333000181", nome: "TOMADOR DE TESTE LTDA", cMun: "1501402", cep: "66000000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" };
let srv, porta, prog, api, BASE, ativa;
const notas = async () => Object.values(await api("/api/notas")).filter((n) => n && n.tipo === "nfse");
const emitir = (desc, extra = {}) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: { descricao: desc, valor: 100, competencia: "2026-12-01", toma: TOMA }, ...extra });
const geradas = () => [...gov.notas.values()].filter((x) => x.chave).length;
const pfxValidade = (de, ate, senha = "teste") => {
  const k = forge.pki.rsa.generateKeyPair(1024), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "05"; c.validity.notBefore = de; c.validity.notAfter = ate;
  const nome = [{ name: "commonName", value: `EMPRESA DE TESTE:${CNPJ}` }]; c.setSubject(nome); c.setIssuer(nome); c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], senha, { algorithm: "3des" })).getBytes(), "binary").toString("base64");
};
const DIA = 86400000;

before(async () => {
  if (!chromium) return;
  srv = falso(); await new Promise((ok) => srv.listen(0, "127.0.0.1", ok)); porta = srv.address().port;
  ({ prog, api, BASE } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" }); assert.ok(c.ok, c.erro);
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA A", crt: 1, cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA A", numero: "1", bairro: "MARCO", cep: "66093675" } });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
});
after(() => { prog?.kill(); srv?.close(); });
beforeEach(() => { gov.modo = []; gov.externos = false; });

async function comResposta(modo) {
  const antes = gov.posts.length, geradasAntes = geradas();
  gov.modo = [modo];
  const r1 = await emitir(`SERVICO RESPOSTA ${modo}`);
  assert.equal(r1.status, "pendente", r1.erro || r1.motivo);
  assert.match(r1.mensagem, /Não tive resposta confirmada/);
  const n1 = (await notas()).find((n) => n.chave === r1.chave);
  assert.equal(n1.status, "pendente");
  assert.equal(n1.tentativas.at(-1).resultado, "indeterminado");
  assert.ok(n1.tentativas.at(-1).arquivo, "o XML assinado da tentativa fica guardado");
  assert.equal(gov.posts.length, antes + 1, "nada reenviado sozinho");
  // nova emissão (a pessoa acha que falhou e tenta de novo): o EmiteJá consulta antes e NÃO envia outra DPS
  const r2 = await emitir(`SERVICO RESPOSTA ${modo}`);
  assert.equal(r2.ok, false); assert.match(r2.erro, /Nenhuma nota nova foi enviada.*FOI autorizada/);
  assert.equal(gov.posts.length, antes + 1);
  const n1b = (await notas()).find((n) => n.chave === r1.chave);
  assert.equal(n1b.status, "autorizada"); assert.ok(n1b.nNFSe);
  assert.match(n1b.avisoEnvio || "", /recuperada pela consulta/);
  assert.equal(geradas(), geradasAntes + 1, "uma operação, uma NFS-e");
  // é outra operação: emite de novo e sai com o número seguinte (uma NFS-e nova, sem E0014)
  const r3 = await emitir(`OUTRO SERVICO ${modo}`);
  assert.equal(r3.status, "autorizada", r3.erro || r3.motivo);
  assert.equal(r3.numero, n1b.numero + 1);
  assert.equal(geradas(), geradasAntes + 2);
}

test("Governo recebe e autoriza, resposta 502: pendente, consulta acha a nota, nenhuma duplicada", pular, () => comResposta("502"));
test("Governo recebe e autoriza, resposta HTML: pendente, consulta acha a nota, nenhuma duplicada", pular, () => comResposta("html"));

test("Falha antes de o governo receber: não enviada, número livre, sem nota no governo", pular, async () => {
  const geradasAntes = geradas(), postsAntes = gov.posts.length;
  await new Promise((ok) => srv.close(ok)); // Emissor Nacional fora do ar: conexão recusada
  const r = await emitir("SERVICO SEM CONEXAO");
  await new Promise((ok) => srv.listen(porta, "127.0.0.1", ok));
  assert.equal(r.status, "nao_enviada", r.erro || r.motivo); assert.match(r.motivo, /número continua livre/);
  assert.equal(gov.posts.length, postsAntes); assert.equal(geradas(), geradasAntes);
  const r2 = await emitir("SERVICO SEM CONEXAO");
  assert.equal(r2.status, "autorizada", r2.erro || r2.motivo); assert.equal(r2.numero, r.numero, "o mesmo número, que ficou livre");
  assert.equal(geradas(), geradasAntes + 1);
});

test("Consultar depois de resposta 502 acha a nota autorizada (recuperação manual)", pular, async () => {
  gov.modo = ["502"];
  const r1 = await emitir("SERVICO CONSULTA MANUAL");
  assert.equal(r1.status, "pendente");
  const c = await api("/api/nfe/consultar", { chave: r1.chave });
  assert.equal(c.status, "autorizada", c.erro); assert.ok(c.nNFSe);
  assert.ok(fs.readdirSync(path.join(BASE, "dados"), { recursive: true }).some((f) => String(f).includes(r1.chave) && /nfse.*\.xml$/.test(String(f))), "XML da NFS-e guardado");
});

test("E0014 de um número que o próprio EmiteJá já enviou: não pula número, fica pendente e a consulta recupera", pular, async () => {
  gov.modo = ["502"];
  const r1 = await emitir("SERVICO E0014");
  assert.equal(r1.status, "pendente");
  // simula o comportamento antigo (antes desta correção): a nota tinha ficado "rejeitada" e o número livre
  const arq = path.join(BASE, "dados", "empresas", ativa, "notas.json");
  const f = fs.existsSync(arq) ? arq : fs.readdirSync(path.join(BASE, "dados"), { recursive: true }).map((x) => path.join(BASE, "dados", String(x))).find((x) => x.endsWith("notas.json") && fs.readFileSync(x, "utf8").includes(r1.chave));
  const l = JSON.parse(fs.readFileSync(f, "utf8"));
  l.find((n) => n.chave === r1.chave).status = "rejeitada";
  fs.writeFileSync(f, JSON.stringify(l));
  const geradasAntes = geradas();
  const r2 = await emitir("SERVICO E0014 DE NOVO");
  assert.equal(r2.status, "pendente", r2.erro || r2.motivo);
  assert.match(r2.motivo, /E0014.*já tinha enviado este número.*não foi pulado/);
  assert.equal(r2.numero, r1.numero); assert.equal(geradas(), geradasAntes, "nenhuma NFS-e nova");
  // a próxima emissão consulta antes e recupera a NFS-e que o envio anterior gerou
  const r3 = await emitir("SERVICO E0014 TERCEIRA");
  assert.equal(r3.ok, false); assert.match(r3.erro, /FOI autorizada/);
  const n = (await notas()).find((x) => x.chave === r1.chave);
  assert.equal(n.status, "autorizada"); assert.match(n.avisoEnvio, /envio anterior deste mesmo número/);
  assert.equal(n.cliente, TOMA.nome); assert.equal(geradas(), geradasAntes);
});

test("E0014 de número usado fora do EmiteJá continua pulando para o seguinte (com mensagem correta)", pular, async () => {
  gov.externos = true;
  const geradasAntes = geradas();
  const r = await emitir("SERVICO NUMERO EXTERNO");
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  assert.match(r.mensagem, /^O número \d+ já tinha sido usado fora do EmiteJá/);
  assert.equal(geradas(), geradasAntes + 1);
});

test("Certificado: válido emite; vencido e ainda não válido bloqueiam sem transmitir; senha errada e arquivo inválido têm mensagens próprias", pular, async () => {
  const errada = await api("/api/certificado", { pfxBase64: pfxDeTeste("certa"), senha: "errada" });
  assert.equal(errada.ok, false); assert.match(errada.erro, /Senha do certificado incorreta/);
  const lixo = await api("/api/certificado", { pfxBase64: Buffer.from("isto não é um pfx").toString("base64"), senha: "x" });
  assert.equal(lixo.ok, false); assert.match(lixo.erro, /não é um certificado \.pfx válido/);
  for (const [nome, de, ate, re] of [["vencido", Date.now() - 400 * DIA, Date.now() - 5 * DIA, /venceu em/], ["futuro", Date.now() + 5 * DIA, Date.now() + 400 * DIA, /só começa a valer/]]) {
    const a = await api("/api/certificado", { pfxBase64: pfxValidade(new Date(de), new Date(ate)), senha: "teste" });
    assert.ok(a.ok, a.erro); assert.match(a.certificado.problema, re, nome);
    const postsAntes = gov.posts.length;
    const r = await emitir(`SERVICO CERTIFICADO ${nome}`);
    assert.equal(r.ok, false, nome); assert.match(r.erro, re); assert.doesNotMatch(r.erro, /senha/i);
    assert.equal(gov.posts.length, postsAntes, `nada transmitido com certificado ${nome}`);
  }
  const v = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(v.ok); assert.equal(v.certificado.problema, null);
  const ok = await emitir("SERVICO CERTIFICADO VALIDO");
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
});

test("Produção: troca automática de versão não muda a configuração sem confirmação", pular, async () => {
  const antes = (await api("/api/estado")).nfse;
  gov.modo = ["versao"];
  const r = await emitir("SERVICO PRODUCAO VERSAO", { tpAmb: 1, confirmarProducao: true });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  assert.deepEqual(gov.posts.slice(-2).map((p) => p.versao), ["1.01", "1.02"]);
  assert.match(r.avisoEnvio, /configuração de produção NÃO foi mudada/);
  const est = await api("/api/estado");
  assert.deepEqual(est.nfse.versao?.[1], antes.versao?.[1], "versão de produção não mudou sozinha");
  assert.equal(est.nfse.trocaSugerida[1].versao, "1.02");
  const sem = await api("/api/nfse/versao", { acao: "aceitar" });
  assert.equal(sem.ok, false); assert.match(sem.erro, /Confirme/);
  const com = await api("/api/nfse/versao", { acao: "aceitar", confirmar: true });
  assert.ok(com.ok, com.erro); assert.equal(com.nfse.versao[1], "1.02"); assert.equal(com.nfse.trocaSugerida[1], undefined);
  const reg = fs.readdirSync(path.join(BASE, "dados"), { recursive: true }).map(String).filter((x) => x.endsWith(".jsonl"))
    .map((x) => fs.readFileSync(path.join(BASE, "dados", x), "utf8")).join("\n");
  assert.match(reg, /troca de versão sugerida \(produção\)/); assert.match(reg, /troca de versão confirmada \(produção\)/);
});
