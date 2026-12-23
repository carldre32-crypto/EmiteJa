// Correções da validação operacional (10/12/2026), sem rede: resposta sem resultado confirmado, validade do
// certificado, trava da senha falsa de teste e backup que nunca troca uma cópia íntegra por um XML danificado.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import forge from "node-forge";
import * as nfse from "../src/nfse.js";
import * as envio from "../src/envio.js";
import * as sefaz from "../src/sefaz.js";
import { dpapiFalso } from "../src/senhas.js";
import * as backup from "../src/backup.js";

test("Só é recusa a resposta 4xx com a lista de erros do Emissor Nacional", () => {
  const erro = { erros: [{ Codigo: "E0001", Descricao: "Recusa" }] };
  assert.equal(nfse.recusaConfirmada({ status: 400, json: erro }), true);
  assert.equal(nfse.recusaConfirmada({ status: 400, json: { Erros: [{ codigo: "E0314" }] } }), true);
  for (const r of [{ status: 502, json: null, texto: "<html>Bad Gateway</html>" }, { status: 503, json: erro }, { status: 500, json: erro },
    { status: 200, json: null, texto: "<html>proxy</html>" }, { status: 201, json: {} }, { status: 400, json: null, texto: "<html>400</html>" },
    { status: 403, json: { message: "Forbidden" } }, { status: 400, json: { erros: [] } }, { status: 0 }])
    assert.equal(nfse.recusaConfirmada(r), false, JSON.stringify(r));
});

test("Resultado indeterminado fica registrado na tentativa, com o XML assinado, e nada é reenviado", async () => {
  let envios = 0;
  const r = await envio.enviarComTentativas({
    opc: { versao: "1.02", leiaute: "20261124" }, tpAmb: 2, emp: {}, dados: {},
    montar: () => ({ xml: "<DPS/>" }),
    enviar: async (xml, antes) => { antes("<DPS assinada/>"); envios++; throw Object.assign(new Error("HTTP 502"), { indeterminado: true, http: 502 }); },
    guardar: (n) => `dps-tentativa-${n}.xml`, registrar() {},
  });
  assert.equal(envios, 1);
  assert.equal(r.tentativas[0].resultado, "indeterminado"); assert.equal(r.tentativas[0].http, 502);
  assert.equal(r.tentativas[0].arquivo, "dps-tentativa-1.xml");
  assert.ok(r.erro && !r.erro.naoEnviado);
});

const DIA = 86400000;
function pfx(de, ate, senha = "s") {
  const k = forge.pki.rsa.generateKeyPair(1024), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "07"; c.validity.notBefore = de; c.validity.notAfter = ate;
  const nome = [{ name: "commonName", value: "EMPRESA:11343899000161" }]; c.setSubject(nome); c.setIssuer(nome); c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], senha, { algorithm: "3des" })).getBytes(), "binary");
}

test("Certificado válido, vencido, ainda não válido, senha errada e arquivo inválido são casos diferentes", () => {
  const agora = new Date();
  const valido = sefaz.abrirCertificado(pfx(new Date(agora - DIA), new Date(+agora + 300 * DIA)), "s");
  assert.equal(sefaz.problemaValidade(valido, agora), null);
  const vencido = sefaz.abrirCertificado(pfx(new Date(agora - 400 * DIA), new Date(agora - DIA)), "s"); // abre: vencido não é erro de senha
  assert.match(sefaz.problemaValidade(vencido, agora), /venceu em \d{2}\/\d{2}\/\d{4}.*bloqueados/);
  const futuro = sefaz.abrirCertificado(pfx(new Date(+agora + DIA), new Date(+agora + 400 * DIA)), "s");
  assert.match(sefaz.problemaValidade(futuro, agora), /só começa a valer/);
  // um dia depois do vencimento de um certificado que hoje vale
  assert.match(sefaz.problemaValidade(valido, new Date(+agora + 301 * DIA)), /venceu/);
  assert.throws(() => sefaz.abrirCertificado(pfx(new Date(agora - DIA), new Date(+agora + DIA), "certa"), "errada"), (e) => e.erroCert === "senha" && /Senha do certificado incorreta/.test(e.message));
  assert.throws(() => sefaz.abrirCertificado(Buffer.from("não é pfx"), "x"), (e) => e.erroCert === "arquivo" && /não é um certificado \.pfx válido/.test(e.message));
});

test("Senha falsa de teste (sem DPAPI) só com modo de teste e fora do Windows", () => {
  assert.equal(dpapiFalso({ EMITEJA_DPAPI_FALSO: "1", EMITEJA_MODO_TESTE: "1" }, "linux"), true);
  assert.equal(dpapiFalso({ EMITEJA_DPAPI_FALSO: "1" }, "linux"), false);
  assert.equal(dpapiFalso({ EMITEJA_DPAPI_FALSO: "1", EMITEJA_MODO_TESTE: "1" }, "win32"), false);
  assert.equal(dpapiFalso({ EMITEJA_MODO_TESTE: "1" }, "linux"), false);
});

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
function pastaComNota() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "emiteja-bk-"));
  const dados = path.join(raiz, "dados"), nota = path.join(dados, "empresas", "x", "producao", "2026", "2026-12", "DPS1");
  fs.mkdirSync(nota, { recursive: true });
  const xml = "<NFSe>original</NFSe>";
  fs.writeFileSync(path.join(nota, "nfse.xml"), xml);
  fs.writeFileSync(path.join(nota, "manifesto.json"), JSON.stringify({ "nfse.xml": { sha256: sha(xml) } }));
  return { raiz, dados, nota, destino: path.join(raiz, "bk"), xml };
}
const noBackup = (p, ...r) => path.join(p.destino, "EmiteJa-backup", "empresas", "x", "producao", "2026", "2026-12", "DPS1", ...r);

test("Backup: XML danificado na pasta de dados não substitui a cópia íntegra do backup", async () => {
  const p = pastaComNota();
  const r1 = await backup.fazer(p.dados, p.destino);
  assert.equal(r1.totalProblemas, 0); assert.equal(fs.readFileSync(noBackup(p, "nfse.xml"), "utf8"), p.xml);
  // o arquivo da pasta de dados é estragado (disco, vírus): mesmo nome, conteúdo e data novos
  fs.writeFileSync(path.join(p.nota, "nfse.xml"), "XXXX conteúdo cifrado XXXX");
  const r2 = await backup.fazer(p.dados, p.destino);
  assert.equal(r2.totalRecusados, 1); assert.match(r2.recusados[0], /diferente do manifesto/);
  assert.equal(fs.readFileSync(noBackup(p, "nfse.xml"), "utf8"), p.xml, "a cópia boa ficou");
  assert.equal(r2.totalProblemas, 0);
});

test("Backup: cópia diferente no destino é guardada com outro nome antes de trocar; manifesto que perde registros não substitui", async () => {
  const p = pastaComNota();
  await backup.fazer(p.dados, p.destino);
  fs.writeFileSync(noBackup(p, "nfse.xml"), "cópia velha diferente"); // o destino tinha outra versão
  fs.utimesSync(noBackup(p, "nfse.xml"), new Date(0), new Date(0));
  const r = await backup.fazer(p.dados, p.destino);
  assert.equal(r.preservados, 1);
  assert.equal(fs.readFileSync(noBackup(p, "nfse.xml"), "utf8"), p.xml);
  assert.ok(fs.readdirSync(noBackup(p)).some((f) => /^nfse\.xml\.anterior-\d{14}$/.test(f)));
  // manifesto da pasta de dados que perdeu o registro do XML: o do backup fica
  fs.writeFileSync(path.join(p.nota, "manifesto.json"), JSON.stringify({}));
  const r2 = await backup.fazer(p.dados, p.destino);
  assert.ok(r2.recusados.some((x) => /manifesto/.test(x)));
  assert.ok(JSON.parse(fs.readFileSync(noBackup(p, "manifesto.json"), "utf8"))["nfse.xml"]);
});
