// Ponta a ponta do E0314 em produção, com o programa empacotado (programa/emiteja.cjs) e um Emissor Nacional FALSO
// no próprio computador (EMITEJA_SEFIN_SIMULADO, em modo de teste). Nada sai para a internet; nenhuma NFS-e real é transmitida.
// Recusa E0314 -> fecha e reabre a tela -> o cartão volta com o mesmo pedido e prazo -> confirma -> autoriza.
// Também: pedido cancelado, vencido, falha local antes de transmitir, envio sem resposta, transmissão demorada e troca de empresa.
// Usa o programa empacotado: "npm run testar" já roda o build antes. Precisa do Playwright (sem ele o teste é pulado).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium, AQUI, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma } from "./e2e-comum.mjs";

// ---------- programa ----------
let srv, prog, URLBASE, TOKEN, BASE, ativa, nav, api;
const DADOS = { descricao: "SERVICOS DE ASSESSORIA CONTABIL", retencao: 1, valor: 1621, competencia: "2026-12-08", cNBS: "113022100",
  toma: { doc: "44641193000135", nome: "INSTITUTO PROGRAMADORES DO AMANHA", cMun: "3106200", cep: "30130011", logradouro: "AFONSO PENA", numero: "2881", bairro: "FUNCIONARIOS" } };
const emitir = () => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 1, confirmarProducao: true, dados: DADOS });
const notasArq = (emp = ativa) => path.join(BASE, "dados", "empresas", emp, "notas.json");
const editarNota = (chave, fn) => { const l = JSON.parse(fs.readFileSync(notasArq(), "utf8")); fn(l.find((n) => n.chave === chave && n.confirmacao)); fs.writeFileSync(notasArq(), JSON.stringify(l)); };

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  ativa = (await api("/api/estado")).ativa;
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro);
  ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cTribMun: "001", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301" } });
  assert.ok(e.ok, e.erro);
  ativa = e.ativa;
  nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

// Abre a tela do zero (como fechar e abrir o navegador), vai a Notas emitidas e abre o cartão da nota recusada.
async function cartaoNaTela(id) {
  const pg = await nav.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-hist"]');
  await pg.locator("#h-body tr").first().waitFor().catch(() => {});
  await pg.click(`button[data-ver-pedido="${id}"]`, { timeout: 10000 });
  const card = pg.locator(`#h-cancel [data-pedido="${id}"]`);
  await card.waitFor();
  return { pg, erros, validoAte: await card.getAttribute("data-valido-ate"), estado: await pg.locator("#h-cancel .confirm").getAttribute("data-estado") };
}

test("E0314 em produção: recusa, cartão recuperado depois de fechar a tela, confirmação única e autorização", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r = await emitir();
  assert.equal(r.status, "rejeitada", r.erro || r.motivo);
  assert.equal(r.confirmacao.estado, "pendente");
  assert.equal(gov.recebidos.length, 1);                       // parou: não reenviou sozinho
  assert.match(gov.recebidos[0].xml, /<cTribMun>001<\/cTribMun>/);
  const id = r.confirmacao.id;

  // fecha e reabre a tela duas vezes: mesmo pedido, mesmo prazo, nenhuma DPS nova
  for (let i = 0; i < 2; i++) {
    const t = await cartaoNaTela(id);
    assert.equal(t.validoAte, r.confirmacao.validoAte); assert.equal(t.estado, "pendente"); assert.deepEqual(t.erros, []);
    await t.pg.close();
  }
  assert.equal(gov.recebidos.length, 1);

  // confirma pela tela, com duplo clique
  const t = await cartaoNaTela(id);
  await t.pg.check('#h-cancel .confirm input[type="checkbox"]');
  await t.pg.dblclick("#h-cancel .confirm button.prod");
  await t.pg.locator("#h-cancel .result.ok").waitFor({ timeout: 20000 });
  await t.pg.close();
  assert.equal(gov.recebidos.length, 2);                       // um só reenvio
  assert.doesNotMatch(gov.recebidos[1].xml, /<cTribMun>/);
  // mesmo conteúdo fiscal, só sem o código municipal
  const sem = (x) => x.replace(/<cTribMun>001<\/cTribMun>/, "").replace(/Id="[^"]*"/, "").replace(/<dhEmi>[^<]*/, "").replace(/<nDPS>[^<]*/, "").replace(/<Signature[\s\S]*<\/Signature>/, "");
  assert.equal(sem(gov.recebidos[1].xml), sem(gov.recebidos[0].xml));

  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "consumida"); assert.equal(v.confirmacao.resultado.status, "autorizada");
  // produção, reenvio confirmado: o registro diz que o código municipal não foi, e o dhEmi é o da DPS autorizada
  const aut = JSON.parse(fs.readFileSync(notasArq(), "utf8")).find((n) => n.status === "autorizada");
  assert.equal(aut.origemFiscal.cTribMun.valor, ""); assert.equal(aut.origemFiscal.cTribMun.origem, "vazio");
  assert.equal(aut.origemFiscal.cTribMun.retirado.valor, "001");
  assert.equal(aut.dhEmi, gov.recebidos[1].xml.match(/<dhEmi>([^<]*)/)[1]);
  const de_novo = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(de_novo.ok, false); assert.match(de_novo.erro, /já foi usada/);
  assert.equal(gov.recebidos.length, 2);
  const t2 = await cartaoNaTela(id); assert.equal(t2.estado, "consumida"); await t2.pg.close();
});

test("Pedido cancelado pela tela não permite reenvio", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const { confirmacao: { id } } = await emitir();
  const t = await cartaoNaTela(id);
  await t.pg.click("#h-cancel .confirm button:not(.prod)");
  await t.pg.locator('#h-cancel [data-estado="cancelada"]').waitFor();
  await t.pg.close();
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /interrompida/);
  assert.equal(gov.recebidos.length, 1);
});

test("Pedido vencido não permite reenvio e a tela mostra que venceu", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  editarNota(r0.chave, (n) => { n.confirmacao.validoAte = new Date(Date.now() - 60000).toISOString(); });
  const t = await cartaoNaTela(id); assert.equal(t.estado, "expirada"); await t.pg.close();
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /venceu/);
  assert.equal(gov.recebidos.length, 1);
});

test("Falha local antes de transmitir não gasta a confirmação", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  // uma nota de produção com situação incerta impede reservar número (falha local, antes do envio)
  const l = JSON.parse(fs.readFileSync(notasArq(), "utf8"));
  l.unshift({ chave: "DPS-INCERTA", tipo: "nfse", tpAmb: 1, serie: 1, numero: 999, status: "pendente", competencia: "2026-12", dhEmi: new Date().toISOString() });
  fs.writeFileSync(notasArq(), JSON.stringify(l));
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.ok, false); assert.match(r.erro, /Nenhuma nota nova foi enviada/);
  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "pendente"); assert.match(v.confirmacao.ultimaFalhaLocal.motivo, /Nenhuma nota nova foi enviada/);
  assert.equal(gov.recebidos.length, 1);
  // resolvida a pendência, a mesma confirmação ainda vale
  fs.writeFileSync(notasArq(), JSON.stringify(JSON.parse(fs.readFileSync(notasArq(), "utf8")).filter((n) => n.chave !== "DPS-INCERTA")));
  const ok = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(ok.status, "autorizada", ok.erro);
  assert.equal(gov.recebidos.length, 2);
});

test("Envio sem resposta: confirmação fica em transmissão iniciada e não há reenvio", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  gov.modo = "cair";
  const r = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(r.status, "pendente"); assert.match(r.mensagem, /Consultar/);
  assert.equal(gov.recebidos.length, 2);
  gov.modo = "normal";
  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "transmissao_iniciada");
  const de_novo = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(de_novo.ok, false); assert.match(de_novo.erro, /Não reenvie/);
  assert.equal(gov.recebidos.length, 2);
  // a tentativa sem resposta ficou registrada com o XML
  const nova = JSON.parse(fs.readFileSync(notasArq(), "utf8")).find((n) => n.chave === v.confirmacao.novaNota);
  assert.equal(nova.tentativas.at(-1).resultado, "sem_resposta"); assert.ok(nova.tentativas.at(-1).arquivo);
  // limpeza para os testes seguintes: dá a nota incerta como resolvida (como se a consulta tivesse respondido)
  const l = JSON.parse(fs.readFileSync(notasArq(), "utf8")); l.find((n) => n.chave === nova.chave).status = "rejeitada";
  fs.writeFileSync(notasArq(), JSON.stringify(l));
});

// Outro processo (outro computador na mesma pasta de rede) tentando usar a confirmação, com o relógio adiantado.
const outroProcesso = (id, hash, agora) => execFileSync(process.execPath, [path.join(AQUI, "ajuda-confirmar.mjs"), BASE, id, hash, agora.toISOString()], { encoding: "utf8" }).trim();

test("Transmissão demorada (mais de 3 min): estado gravado antes do envio e outro processo não reutiliza a confirmação", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); assert.ok(r0.confirmacao, JSON.stringify(r0)); const id = r0.confirmacao.id;
  const pedidoNoDisco = () => JSON.parse(fs.readFileSync(notasArq(), "utf8")).find((n) => n.confirmacao && n.confirmacao.id === id).confirmacao;
  let soltar, noDiscoAoReceber;
  const recebeu = new Promise((ok) => { gov.aoReceber = (fn) => { noDiscoAoReceber = pedidoNoDisco(); soltar = fn; ok(); }; });
  gov.modo = "segurar";
  const envio = api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  await recebeu;                                                          // o governo recebeu e ainda não respondeu
  // no instante em que o governo recebeu, o arquivo já dizia "transmissão iniciada"
  assert.ok(noDiscoAoReceber.transmissaoIniciadaEm, "transmissaoIniciadaEm não estava gravado quando o governo recebeu");
  assert.ok(noDiscoAoReceber.reservadaEm);
  // outro processo, com o relógio 4, 10 e 60 minutos à frente (reserva de 3 min já "vencida"): recusado
  for (const min of [4, 10, 60]) assert.match(outroProcesso(id, noDiscoAoReceber.hash, new Date(Date.now() + min * 60000)), /Não reenvie/);
  // e pela própria tela/servidor também
  const tela = await api("/api/nfse/confirmacao", { acao: "usar", id, empresa: ativa, tpAmb: 1, confirmarProducao: true });
  assert.equal(tela.ok, false);
  assert.equal(gov.recebidos.length, 2);
  soltar();                                                               // o governo responde (recusa de teste)
  const r = await envio;
  assert.equal(r.status, "rejeitada", r.erro);
  assert.equal(pedidoNoDisco().resultado.status, "rejeitada");
  assert.match(outroProcesso(id, noDiscoAoReceber.hash, new Date(Date.now() + 4 * 60000)), /já foi usada/);
  assert.equal(gov.recebidos.length, 2);                                  // nenhum envio a mais
});

test("Confirmação presa à empresa e à pasta de dados de origem", { skip: !chromium && "Playwright não instalado" }, async () => {
  gov.recebidos = []; gov.modo = "normal";
  const r0 = await emitir(); const id = r0.confirmacao.id;
  const A = ativa;
  const usar = (empresa) => api("/api/nfse/confirmacao", { acao: "usar", id, empresa, tpAmb: 1, confirmarProducao: true });
  const cancelar = (empresa) => api("/api/nfse/confirmacao", { acao: "cancelar", id, empresa });

  // troca para outra empresa
  const nova = await api("/api/empresas/nova", {});
  assert.ok(nova.ok, nova.erro); const B = nova.ativa; assert.notEqual(B, A);
  ativa = B;
  for (const r of [await api("/api/nfse/confirmacao?id=" + id), await usar(B), await usar(A), await cancelar(B), await cancelar(A)]) assert.equal(r.ok, false);

  // mesmo copiando a nota recusada para dentro da outra empresa, a confirmação não serve lá
  const notaA = JSON.parse(fs.readFileSync(notasArq(A), "utf8")).find((n) => n.confirmacao && n.confirmacao.id === id);
  fs.writeFileSync(notasArq(B), JSON.stringify([notaA]));
  const ver = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(ver.ok, false); assert.match(ver.erro, /outra empresa ou de outra pasta/);
  const u = await usar(B); assert.equal(u.ok, false); assert.match(u.erro, /outra empresa ou de outra pasta/);
  const c = await cancelar(B); assert.equal(c.ok, false); assert.match(c.erro, /outra empresa ou de outra pasta/);
  assert.equal(JSON.parse(fs.readFileSync(notasArq(B), "utf8"))[0].confirmacao.canceladoEm, undefined);
  assert.equal(gov.recebidos.length, 1);

  // volta para a empresa de origem: o pedido continua pendente e intacto
  const volta = await api("/api/empresas/usar", { id: A });
  assert.ok(volta.ok, volta.erro); ativa = A;
  const v = await api("/api/nfse/confirmacao?id=" + id);
  assert.equal(v.confirmacao.estado, "pendente");

  // a mesma empresa em OUTRA pasta de dados (identificador da pasta diferente): recusado
  const idArq = path.join(BASE, "dados", "empresas", A, "id-pasta.txt");
  const original = fs.readFileSync(idArq, "utf8");
  fs.writeFileSync(idArq, "00000000-0000-4000-8000-000000000000");
  try {
    const o = await api("/api/nfse/confirmacao?id=" + id);
    assert.equal(o.ok, false); assert.match(o.erro, /outra empresa ou de outra pasta/);
    const ou = await usar(A); assert.equal(ou.ok, false); assert.match(ou.erro, /outra empresa ou de outra pasta/);
  } finally { fs.writeFileSync(idArq, original); }
  assert.equal(gov.recebidos.length, 1);

  // de volta à pasta certa, a confirmação ainda funciona uma vez
  const ok = await usar(A);
  assert.equal(ok.status, "autorizada", ok.erro);
  assert.equal(gov.recebidos.length, 2);
});
