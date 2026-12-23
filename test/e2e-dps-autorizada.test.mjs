// Ponta a ponta: a DPS guardada como definitiva é a que o governo autorizou, mesmo com o número reaproveitado depois de
// recusas, e o NBS incompatível com o serviço não chega ao governo. Emissor Nacional FALSO: nenhuma NFS-e real é transmitida.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

const EMPRESA = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "21", cTribNac: "171901", cTribMun: "001", cNBS: "113022100", fone: "9132428603", email: "TESTE@EXEMPLO.COM.BR", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" };
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1500, competencia: "2026-12-08",
  toma: { doc: "44641193000135", nome: "TOMADOR DE TESTE", cMun: "1501402", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" } };
let srv, prog, api, BASE, ativa;
const emitir = (mais = {}, tpAmb = 2) => api("/api/nfse/emitir", { empresa: ativa, tpAmb, dados: { ...DADOS, ...mais } });
const arqNotas = () => path.join(BASE, "dados", "empresas", ativa, "notas.json");
const notas = () => JSON.parse(fs.readFileSync(arqNotas(), "utf8"));
const pasta = (r) => path.join(BASE, "dados", "empresas", ativa, "homologacao", "2026", "2026-12", r.chave);
const lerPasta = (r) => Object.fromEntries(fs.readdirSync(pasta(r)).filter((f) => f.endsWith(".xml")).map((f) => [f, fs.readFileSync(path.join(pasta(r), f), "utf8")]));
const conferencia = async (r) => Object.fromEntries((await api("/api/validar", { empresa: ativa, chave: r.chave, pdf: false })).notas[0].itens.map((i) => [i.conferencia, i]));
const salvarEmpresa = async (mais = {}) => { const e = await api("/api/empresa", { empresa: { ...EMPRESA, ...mais } }); assert.ok(e.ok, e.erro); ativa = e.ativa; };

before(async () => {
  srv = await emissorFalso();
  ({ BASE, prog, api } = await abrirPrograma(srv, { env: { EMITEJA_HOJE: "2026-12-31" } }));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  await salvarEmpresa();
  Object.assign(gov, { recebidos: [], modo: "normal", emit: null, completa: true, recusas: [] });
});
after(() => { if (prog) prog.kill(); if (srv) srv.close(); });

test("Recusada, corrigida e autorizada com o mesmo número: a definitiva é a transmitida e autorizada; cada tentativa tem o seu XML", async () => {
  gov.recusas = ["E0015"];
  const rec = await emitir({ valor: 1400 });
  assert.equal(rec.status, "rejeitada", rec.erro);
  const depoisDaRecusa = lerPasta(rec);
  assert.deepEqual(Object.values(depoisDaRecusa), [gov.recebidos[0].xml]);                      // só a tentativa; nada de definitiva
  assert.ok(Object.keys(depoisDaRecusa).every((f) => /^dps-tentativa-/.test(f)));
  // mesma sequência da NFS-e 22: E0015; depois E0314 e reenvio sem o código municipal
  const ok = await emitir();
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.equal(ok.chave, rec.chave); assert.equal(gov.recebidos.length, 3);                     // número reaproveitado
  const xmls = lerPasta(ok);
  assert.equal(xmls["dps-autorizada.xml"], gov.recebidos[2].xml);                               // byte a byte o que foi transmitido
  const tent = Object.keys(xmls).filter((f) => f.startsWith("dps-tentativa-"));
  assert.equal(tent.length, 3);
  assert.deepEqual(tent.map((f) => xmls[f]).sort(), gov.recebidos.map((r) => r.xml).sort());    // uma por envio, todas preservadas
  for (const [f, x] of Object.entries(depoisDaRecusa)) assert.equal(xmls[f], x);
  assert.ok(xmls["nfse.xml"].includes(xmls["dps-autorizada.xml"].replace(/^<\?xml[^>]*\?>/, ""))); // é a que está dentro da NFS-e
  const regs = notas().filter((n) => n.chave === ok.chave);
  assert.deepEqual(regs.map((n) => [n.status, n.tentativas.map((t) => t.resultado)]), [["autorizada", ["rejeitada", "autorizada"]], ["rejeitada", ["rejeitada"]]]);
  for (const t of regs.flatMap((n) => n.tentativas)) assert.ok(xmls[t.arquivo], t.arquivo);
  const c = await conferencia(ok);
  assert.equal(c["Valores tributários"].ok, true, c["Valores tributários"].detalhe);
  assert.equal(c["DPS guardada é a autorizada"].ok, true); assert.match(c["DPS guardada é a autorizada"].detalhe, /dps-autorizada\.xml/);
});

test("Nota antiga com o dps.xml da tentativa recusada (como a NFS-e 22): lê a DPS certa e não altera nenhum arquivo", async () => {
  const ok = notas().find((n) => n.status === "autorizada"), dir = pasta(ok), man = path.join(dir, "manifesto.json");
  const m = JSON.parse(fs.readFileSync(man, "utf8")), velha = Object.keys(m).find((f) => fs.readFileSync(path.join(dir, f), "utf8") === gov.recebidos[0].xml);
  // deixa a pasta como a versão anterior deixava
  fs.renameSync(path.join(dir, "dps-autorizada.xml"), path.join(dir, "..", "fora.xml")); const { "dps-autorizada.xml": certa, ...resto } = m;
  fs.copyFileSync(path.join(dir, velha), path.join(dir, "dps.xml")); fs.writeFileSync(man, JSON.stringify({ ...resto, "dps.xml": m[velha] }));
  const digital = () => fs.readdirSync(dir).sort().map((f) => f + crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex")).join();
  const antes = digital();
  const c = await conferencia(ok);
  assert.equal(c["Valores tributários"].ok, true, c["Valores tributários"].detalhe);
  assert.equal(c["DPS guardada é a autorizada"].ok, true); assert.match(c["DPS guardada é a autorizada"].detalhe, /dps-tentativa-/);
  assert.equal(digital(), antes);
  // sem a tentativa autorizada, a validação diz que a DPS guardada não é a autorizada, em vez de comparar calada com a errada
  const t = path.join(dir, ok.tentativas.at(-1).arquivo); fs.renameSync(t, t + ".guardada");
  assert.equal((await conferencia(ok))["DPS guardada é a autorizada"].ok, false);
  fs.renameSync(t + ".guardada", t);
  // arquivo alterado à mão, com a assinatura igual: também é acusado
  const x = fs.readFileSync(t, "utf8"); fs.writeFileSync(t, x.replace("1500.00", "1501.00"));
  const alt = (await conferencia(ok))["DPS guardada é a autorizada"]; assert.equal(alt.ok, false); assert.match(alt.detalhe, /alterado depois de gravado/);
  fs.writeFileSync(t, x);
});

test("Envio sem resposta: nada vira definitivo até a consulta; depois, a definitiva é a tentativa que está dentro da NFS-e", async () => {
  const antes = gov.recebidos.length;
  gov.recusas = ["E0314"]; gov.modo = "normal";
  // 1ª tentativa recusada (E0314); a 2ª chega ao governo e a resposta se perde
  gov.aoRecusar = () => (gov.modo = "cair");
  await emitir({ valor: 1600 });
  gov.aoRecusar = null; gov.modo = "normal";
  assert.equal(gov.recebidos.length, antes + 2); assert.equal(notas()[0].status, "pendente");
  const reg = notas()[0];
  assert.ok(!lerPasta(reg)["dps-autorizada.xml"]);
  const xml = gov.recebidos.at(-1).xml, ch = "1501402" + "2" + CNPJ + "9".repeat(28);
  gov.consulta = { chave: ch, nfse: `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${ch}"><nNFSe>99</nNFSe><cStat>100</cStat>${xml.replace(/^<\?xml[^>]*\?>/, "")}</infNFSe></NFSe>` };
  const c = await api("/api/nfe/consultar", { chave: reg.chave });
  gov.consulta = null;
  assert.equal(c.status, "autorizada", c.erro || c.motivo);
  assert.equal(lerPasta(reg)["dps-autorizada.xml"], xml);
  assert.equal(gov.recebidos.length, antes + 2);                                                // a consulta não reenvia
});

test("NBS incompatível com o serviço: a prévia avisa, a emissão para antes de reservar número e de enviar, e o cadastro não muda", async () => {
  await salvarEmpresa({ cNBS: "109058000" });
  const estado = await api("/api/estado"), enviados = gov.recebidos.length, n = notas().length;
  assert.ok(estado.avisosConfig.some((a) => a.campo === "cNBS" && a.nivel === "bloqueio"));
  for (const amb of [1, 2]) {
    const v = await api("/api/nfse/visualizar", { empresa: ativa, tpAmb: amb, dados: DADOS });
    assert.equal(v.situacao, "bloquear"); assert.match(v.mensagens.join(" "), /NBS 109058000 não combina com o serviço 171901/);
    const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: amb, confirmarProducao: true, confirmarSemIbsCbs: "0".repeat(32), dados: DADOS });
    assert.equal(r.ok, false); assert.match(r.erro, /Nenhuma nota foi enviada\. O NBS 109058000 não combina/);
  }
  const depois = await api("/api/estado");
  assert.equal(gov.recebidos.length, enviados); assert.equal(notas().length, n);
  assert.deepEqual(depois.nfse.proximo, estado.nfse.proximo); assert.equal(depois.empresa.cNBS, "109058000");
  // a nota com o NBS certo (cópia) sai, e a Configuração continua como estava
  const ok = await emitir({ cNBS: "113022100" });
  assert.equal(ok.status, "autorizada", ok.erro || ok.motivo);
  assert.equal((await api("/api/estado")).empresa.cNBS, "109058000");
});
