// Peças comuns dos testes de ponta a ponta: Emissor Nacional FALSO no próprio computador, certificado de teste
// autoassinado e o programa empacotado aberto numa pasta temporária, em modo de teste. Nada sai para a internet.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import forge from "node-forge";

const require = createRequire(import.meta.url);
export let chromium = null;
try { ({ chromium } = require("playwright")); } catch { /* sem navegador: os testes são pulados */ }
export const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const PROGRAMA = path.join(AQUI, "..", "programa", "emiteja.cjs");
export const CNPJ = "11343899000161";

// ---------- Emissor Nacional falso ----------
export const gov = { recebidos: [], modo: "normal" };
// grupo emit como o Emissor Nacional devolve (dados do Cadastro Nacional)
const emitFalso = (e) => `<emit><CNPJ>${CNPJ}</CNPJ><xNome>${e.razao}</xNome><enderNac><xLgr>${e.logradouro}</xLgr><nro>${e.numero}</nro><xBairro>${e.bairro}</xBairro><cMun>1501402</cMun><UF>PA</UF><CEP>${e.cep}</CEP></enderNac>${e.fone ? `<fone>${e.fone}</fone>` : ""}${e.email ? `<email>${e.email}</email>` : ""}</emit>`;
export function emissorFalso() {
  const s = http.createServer((req, res) => {
    let corpo = ""; req.on("data", (d) => (corpo += d));
    req.on("end", () => {
      if (req.method === "POST" && /\/nfse$/.test(req.url)) {
        const xml = zlib.gunzipSync(Buffer.from(JSON.parse(corpo).dpsXmlGZipB64, "base64")).toString("utf8");
        gov.recebidos.push({ url: req.url, xml });
        if (gov.modo === "cair") { req.socket.destroy(); return; }         // recebeu e não respondeu
        if (gov.modo === "segurar") {                                       // transmissão demorada: só responde quando o teste soltar
          gov.modo = "normal";
          return gov.aoReceber(() => { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ erros: [{ Codigo: "E0001", Descricao: "Recusa de teste" }] })); });
        }
        // recusas programadas pelo teste (uma por envio), antes de responder como sempre
        if (gov.recusas?.length) { gov.aoRecusar?.(); res.writeHead(400, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ erros: [{ Codigo: gov.recusas.shift(), Descricao: "Recusa programada do teste" }] })); }
        if (/<cTribMun>/.test(xml)) {
          res.writeHead(400, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ erros: [{ Codigo: "E0314", Descricao: "Código de tributação municipal não cadastrado para o município" }] }));
        }
        const n = gov.recebidos.length;
        const chave = ("1501402" + "2" + CNPJ + String(n).padStart(13, "0") + "261200001TESTE").slice(0, 50).padEnd(50, "0");
        // gov.completa: NFS-e no formato do Emissor real, com a DPS assinada recebida dentro (para o DANFSe ter o que mostrar).
        // Só repete o que veio na DPS; não calcula tributo nenhum.
        const dps = xml.replace(/^<\?xml[^>]*\?>/, ""), vServ = (dps.match(/<vServ>([^<]+)</) || [])[1] || "";
        const nfse = gov.completa
          ? `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><xLocEmi>Belém</xLocEmi><xLocPrestacao>Belém</xLocPrestacao><nNFSe>${n}</nNFSe><cLocIncid>1501402</cLocIncid><xLocIncid>Belém</xLocIncid><xTribNac>Contabilidade, inclusive serviços técnicos e auxiliares.</xTribNac><ambGer>2</ambGer><tpEmis>1</tpEmis><procEmi>1</procEmi><cStat>100</cStat><dhProc>${gov.dhProc || new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 19) + "-03:00"}</dhProc>${gov.emit ? emitFalso(gov.emit) : ""}<valores><vLiq>${vServ}</vLiq></valores>${gov.ibsNota || ""}${dps}</infNFSe></NFSe>`
          : `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><nNFSe>${n}</nNFSe><dhProc>${gov.dhProc || new Date().toISOString()}</dhProc><cStat>100</cStat>${gov.emit ? emitFalso(gov.emit) : ""}</infNFSe></NFSe>`;
        gov.aoAutorizar?.();                                                // a nota já foi gerada e a resposta vai sair
        res.writeHead(201, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ chaveAcesso: chave, nfseXmlGZipB64: zlib.gzipSync(nfse).toString("base64"), alertas: [] }));
      }
      // gov.consulta { chave, nfse }: a NFS-e que as consultas (por DPS e por chave) devolvem
      if (req.method === "GET" && gov.consulta && /\/(dps|nfse)\/\w+$/.test(req.url)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ chaveAcesso: gov.consulta.chave, nfseXmlGZipB64: zlib.gzipSync(gov.consulta.nfse).toString("base64") }));
      }
      res.writeHead(404); res.end("{}");
    });
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s)));
}

// ---------- certificado de teste (autoassinado, só para assinar o XML localmente) ----------
export function pfxDeTeste(senha = "teste", dias = 1) {
  const k = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "01";
  c.validity.notBefore = new Date(); c.validity.notAfter = new Date(Date.now() + dias * 86400000);
  const nome = [{ name: "commonName", value: `EMPRESA DE TESTE:${CNPJ}` }];
  c.setSubject(nome); c.setIssuer(nome); c.sign(k.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], senha, { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary").toString("base64");
}


// Abre o programa numa pasta temporária, em modo de teste, ligado ao Emissor Nacional falso.
// base: reabrir na mesma pasta (simula fechar e abrir o programa); env: variáveis a mais (ex.: senha falsa de teste).
export async function abrirPrograma(srv, { base, env = {} } = {}) {
  const BASE = base || fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-e2e-"));
  const prog = spawn(process.execPath, [PROGRAMA], { env: { ...process.env, ...env, EMITEJA_BASE: BASE, EMITEJA_NAO_ABRIR: "1", EMITEJA_MODO_TESTE: "1", EMITEJA_PORTA: String(20000 + Math.floor(Math.random() * 20000)),
    EMITEJA_SEFIN_SIMULADO: `http://127.0.0.1:${srv.address().port}` }, stdio: ["ignore", "pipe", "pipe"] });
  const url = await new Promise((ok, falha) => {
    let s = ""; prog.stdout.on("data", (d) => { s += d; const m = s.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/); if (m) ok(m[0]); });
    prog.on("exit", (c) => falha(new Error("programa saiu: " + c + " " + s)));
  });
  const URLBASE = url.replace(/\/\?t=.*/, ""), TOKEN = url.split("t=")[1];
  const chamar = async (p, body) => {
    const r = await fetch(URLBASE + p, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", "X-EmiteJa-Token": TOKEN }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, ...j };
  };
  // Emitir pela tela é: ver a prévia, confirmar o serviço e emitir. Aqui a mesma sequência, salvo quando o teste manda os
  // próprios campos ou pede semPrevia (para conferir a recusa).
  const api = async (p, body) => {
    const m = /^\/api\/(nfe|nfse)\/emitir$/.exec(p);
    if (!m || body.semPrevia || "previa" in body || body.confirmacao) return chamar(p, body);
    const v = await chamar(`/api/${m[1]}/visualizar`, body);
    const requisitosNota = Object.fromEntries((v.servico?.requisitos || []).map((r) => [r.id, true]));
    return chamar(p, { ...body, previa: v.chave, confirmarServico: true, requisitosNota });
  };
  return { BASE, prog, URLBASE, TOKEN, api };
}

// Data daqui a n meses (AAAA-MM-DD): a declaração de redução vale no máximo 12 meses a partir de hoje.
export const emMeses = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };

// Declaração do contador de que a empresa tem direito à redução do cClassTrib 200052 (LC 214/2025, art. 127).
export const declararReducao = (api, empresa, extra = {}) => api("/api/empresa/beneficio", { empresa, cClassTrib: "200052", responsavel: "Contador de Teste", registro: "CRC-PA 012345/O-7", inicio: "2026-01-01", fim: emMeses(11),
  requisitos: { profissaoListada: true, sociosHabilitados: true, semSocioPj: true, naoSociaDePj: true, semOutraAtividade: true, prestadoPelosSocios: true }, ...extra });

// Etapa 7: a emissão de NFS-e fica em cinco seções que abrem e fecham (só a 1ª começa aberta).
// Abre a seção pelo título, como a pessoa faz, antes de mexer nos campos dela.
export async function abrirSecao(pg, n) {
  const d = pg.locator(`#p-nfse details.secao[data-secao="${n}"]`);
  if (!(await d.evaluate((e) => e.open))) await d.locator("summary").click();
}

// Emite uma NFS-e confirmando, só para ela, a falta de IBS/CBS (ou de cIndOp) quando o servidor pedir: primeiro envio
// sem confirmação; se vier "confirmar-sem-ibscbs", reenvia com a chave que o servidor deu para exatamente esses dados.
export async function emitirConfirmandoIbsCbs(api, corpo) {
  const r = await api("/api/nfse/emitir", corpo);
  if (r.codigo !== "confirmar-sem-ibscbs") return r;
  return api("/api/nfse/emitir", { ...corpo, confirmarSemIbsCbs: r.confirmacao });
}
