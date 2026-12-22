// Ponta a ponta da etapa 7: emissão de NFS-e em cinco seções (plano v2), percorrida no programa empacotado com o
// Emissor Nacional falso. Confere seções, campos preservados, resumos, telas pequenas, emissão simulada, Notas
// (com a conferência IBS/CBS), DANFSe, Clientes e Lote. Nada sai para a internet.
// EMITEJA_PRINTS=<pasta> guarda as capturas de tela.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const PRINTS = process.env.EMITEJA_PRINTS || "";
const print = async (alvo, nome, opts = {}) => { if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await alvo.screenshot({ path: path.join(PRINTS, nome), ...opts }); } };
const EMPRESA = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", cMun: "1501402", pTotTribSN: "0", cTribNac: "171901", cTribMun: "001", cNBS: "113022100", fone: "9132428603", email: "BELEM@BLOISEOLIVEIRA.COM.BR",
  logradouro: "AVENIDA ROMULO MAIORANA", numero: "1873", bairro: "MARCO", cep: "66093675", cMun: "1501402", cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: "2" };
// IBS/CBS que o Emissor falso devolve na nota, como a Produção Restrita fez na nota 9 (parâmetros de 2027)
const IBS_NOTA_TESTE = "<IBSCBS><cLocalidadeIncid>3106200</cLocalidadeIncid><xLocalidadeIncid>Belo Horizonte</xLocalidadeIncid><valores><vBC>1621.00</vBC><uf><pIBSUF>0.05</pIBSUF><pRedAliqUF>30.00</pRedAliqUF><pAliqEfetUF>0.04</pAliqEfetUF></uf><mun><pIBSMun>0.05</pIBSMun><pRedAliqMun>30.00</pRedAliqMun><pAliqEfetMun>0.04</pAliqEfetMun></mun><fed><pCBS>11.20</pCBS><pRedAliqCBS>30.00</pRedAliqCBS><pAliqEfetCBS>7.84</pAliqEfetCBS></fed></valores><totCIBS><vTotNF>1621.00</vTotNF><gIBS><vIBSTot>1.14</vIBSTot><gIBSUFTot><vIBSUF>0.57</vIBSUF></gIBSUFTot><gIBSMunTot><vIBSMun>0.57</vIBSMun></gIBSMunTot></gIBS><gCBS><vCBS>127.09</vCBS></gCBS></totCIBS></IBSCBS>";
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;

before(async () => {
  if (!chromium) return;
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" });
  assert.ok(c.ok, c.erro); ativa = c.ativa;
  const e = await api("/api/empresa", { empresa: EMPRESA });
  assert.ok(e.ok, e.erro); ativa = e.ativa;
  gov.recebidos = []; gov.modo = "normal"; gov.completa = true; gov.ibsNota = IBS_NOTA_TESTE;
  nav = await chromium.launch();
});
after(async () => { gov.completa = false; gov.ibsNota = ""; if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

async function telaNfse(viewport = { width: 1280, height: 1000 }) {
  const ctx = await nav.newContext({ viewport });
  const pg = await ctx.newPage();
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]');
  await pg.locator("#s-valor").waitFor();
  return { pg, erros, ctx };
}
const dentro = (pg, n, id) => pg.locator(`#p-nfse details.secao[data-secao="${n}"] #${id}`).count();

test("Cinco seções do plano v2, na ordem; só a primeira aberta; todos os campos antigos no lugar", pular, async () => {
  const { pg, erros, ctx } = await telaNfse();
  const titulos = await pg.locator("#p-nfse details.secao > summary b").allInnerTexts();
  assert.deepEqual(titulos, ["Dados da operação", "Tomador e serviço", "Tributação municipal e federal", "IBS/CBS", "Destinatário e local"]);
  assert.deepEqual(await pg.locator("#p-nfse details.secao").evaluateAll((ds) => ds.map((d) => d.open)), [true, false, false, false, false]);
  const mapa = { 1: ["s-comp-data", "s-valor", "s-desc", "s-obs"], 2: ["s-tomador", "s-doc", "s-nome", "s-email", "s-fone", "s-cep", "s-log", "s-num", "s-comp", "s-bairro", "s-cmun", "s-toma-dif", "s-ctn", "s-cad-hint"],
    3: ["s-aliq", "s-ret"], 4: ["s-prev", "s-rtc"], 5: ["s-ver-dest", "s-ver-local"] };
  for (const [n, ids] of Object.entries(mapa)) for (const id of ids) assert.equal(await dentro(pg, n, id), 1, `${id} na seção ${n}`);
  for (const id of ["s-subst", "s-copia", "s-go", "s-clear", "s-confirm", "s-result"]) assert.equal(await pg.locator("#" + id).count(), 1, id);
  assert.equal(await pg.locator('#p-nfse details.secao[data-secao="1"] label:has(#s-desc) button').count(), 1);  // botão "Tudo em maiúsculas"
  // abrir e fechar pelo título; o estado fica guardado ao voltar
  await abrirSecao(pg, 3);
  await pg.waitForFunction(() => (localStorage.getItem("emiteja-secoes-nfse") || "") === "[true,false,true,false,false]");
  await pg.reload(); await pg.click('nav.menu button[data-p="p-nfse"]');
  assert.deepEqual(await pg.locator("#p-nfse details.secao").evaluateAll((ds) => ds.map((d) => d.open)), [true, false, true, false, false]);
  await pg.locator('#p-nfse details.secao[data-secao="3"] > summary').click();
  assert.equal(await pg.locator('#p-nfse details.secao[data-secao="3"]').evaluate((d) => d.open), false);
  assert.deepEqual(erros, []);
  await ctx.close();
});

test("Resumos e campos só para conferência vêm do formulário e da Configuração", pular, async () => {
  const { pg, erros, ctx } = await telaNfse();
  await pg.fill("#s-comp-data", "2026-12-01");
  await pg.fill("#s-valor", "1.621,00");
  await pg.fill("#s-desc", "SERVICOS DE ASSESSORIA CONTABIL");
  assert.match(await pg.locator("#s-res-1").innerText(), /12\/2026 · R\$\s1\.621,00 · SERVICOS DE ASSESSORIA CONTABIL/);
  assert.match(await pg.locator("#s-res-2").innerText(), /tomador não identificado · serviço 171901/);
  assert.match(await pg.locator("#s-res-3").innerText(), /ISS não retido · 2%/);
  await pg.locator("#s-res-4").filter({ hasText: /^Dentro do DAS$/ }).waitFor();
  assert.match(await pg.locator("#s-res-5").innerText(), /destinatário: o tomador · local 1501402/);
  await abrirSecao(pg, 2); await abrirSecao(pg, 3); await abrirSecao(pg, 5);
  assert.equal(await pg.locator("#s-ver-ctm").innerText(), "001 (da Configuração)");
  assert.equal(await pg.locator("#s-ver-nbs").innerText(), "113022100 (da Configuração)");
  assert.match(await pg.locator("#s-ver-piscofins").innerText(), /0 - PIS\/COFINS\/CSLL Não Retidos/);
  assert.match(await pg.locator("#s-ver-local").innerText(), /1501402 \(município do prestador, da Configuração\)/);
  await pg.selectOption("#s-ret", "2");
  assert.match(await pg.locator("#s-res-3").innerText(), /ISS retido pelo cliente/);
  assert.match(await pg.locator("#s-ver-ret").innerText(), /ISS retido pelo cliente/);
  await pg.selectOption("#s-ret", "1");
  await abrirSecao(pg, 4);
  await print(pg, "etapa7-secoes-desktop.png", { fullPage: true });
  assert.deepEqual(erros, []);
  await ctx.close();
});

test("Tela pequena (celular): sem rolagem lateral, seções legíveis", pular, async () => {
  const { pg, erros, ctx } = await telaNfse({ width: 390, height: 844 });
  await pg.fill("#s-comp-data", "2026-12-01"); await pg.fill("#s-valor", "1.621,00");
  for (const n of [2, 3, 4, 5]) await abrirSecao(pg, n);
  await pg.locator("#s-rtc [data-situacao=\"no-das\"]").waitFor();
  const largura = await pg.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  assert.ok(largura[0] <= largura[1] + 1, `rolagem lateral: ${largura}`);
  for (const id of ["s-doc", "s-valor", "s-aliq", "s-ret", "s-go"]) {
    const b = await pg.locator("#" + id).boundingBox();
    assert.ok(b && b.x >= 0 && b.x + b.width <= 391, `${id} fora da tela: ${JSON.stringify(b)}`);
  }
  await print(pg, "etapa7-secoes-celular.png", { fullPage: true });
  assert.deepEqual(erros, []);
  await ctx.close();
});

test("Emissão simulada pela tela, Notas com conferência IBS/CBS, DANFSe, Clientes e Lote", pular, async () => {
  const { pg, erros, ctx } = await telaNfse();
  await pg.fill("#s-comp-data", "2026-12-08"); await pg.fill("#s-valor", "1.621,00"); await pg.fill("#s-desc", "SERVICOS DE ASSESSORIA CONTABIL");
  await abrirSecao(pg, 2);
  await pg.fill("#s-doc", "11222333000181"); await pg.fill("#s-nome", "TOMADOR FICTICIO DE TESTE LTDA");
  await pg.fill("#s-cep", "30130000"); await pg.fill("#s-log", "RUA DE TESTE"); await pg.fill("#s-num", "100"); await pg.fill("#s-bairro", "CENTRO"); await pg.fill("#s-cmun", "3106200");
  await pg.click("#s-go");
  await pg.check("#s-confirm [data-servico]");
  await pg.locator("#s-confirm button", { hasText: "Emitir em teste" }).click();
  await pg.locator("#s-result").filter({ hasText: /autorizada|gerada/i }).waitFor({ timeout: 20000 });
  // a empresa tem código municipal: o Emissor falso recusa com E0314 e, no teste, o EmiteJá reenvia sem ele (etapa 1)
  assert.ok(gov.recebidos.length >= 1);
  const dps = gov.recebidos.at(-1).xml;
  assert.match(dps, /<CST>200<\/CST><cClassTrib>200052<\/cClassTrib>/);
  assert.doesNotMatch(dps, /vBC|pIBS|pCBS/);                        // prévia fora da DPS
  // o registro segue a DPS autorizada: cTribMun retirado depois do E0314 e dhEmi da última tentativa
  if (gov.recebidos.length >= 2 && /<cTribMun>/.test(gov.recebidos.at(-2).xml) && !/<cTribMun>/.test(dps)) {
    const reg = JSON.parse(fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "notas.json"), "utf8")).filter((n) => n.status === "autorizada").at(-1);
    assert.deepEqual(reg.origemFiscal.cTribMun, { valor: "", origem: "vazio",
      retirado: { valor: "001", origem: "configuracao", motivo: "O ambiente de teste recusou o código municipal 001 (E0314); reenvio sem ele." } });
    assert.equal(reg.dhEmi, dps.match(/<dhEmi>([^<]*)/)[1]);
    assert.equal(reg.tentativas.length, 2);                          // histórico das tentativas preservado
  } else assert.fail("o Emissor falso devia recusar o código municipal (E0314) antes de autorizar");
  // Notas: conferir IBS/CBS da nota (teste: Produção Restrita com parâmetros de 2027)
  await pg.click('nav.menu button[data-p="p-hist"]');
  const botao = pg.locator("#h-body [data-conferir-ibscbs]").first();
  await botao.waitFor();
  const xmlAntes = await (await fetch(`${URLBASE}/xml/${await botao.getAttribute("data-conferir-ibscbs")}?t=${TOKEN}&e=${encodeURIComponent(ativa)}`)).text();
  await botao.click();
  const conf = pg.locator("#h-ibscbs");
  await conf.locator("[data-resultado]").waitFor();
  const t = (await conf.innerText()).replace(/\s+/g, " ");
  assert.match(t, /Conferência IBS\/CBS · NFS-e \d+ \(ambiente de teste\)/);
  assert.match(t, /Alíquota CBS 0,90% 11,20% ?Diferente/);
  assert.match(t, /Base de cálculo R\$ 1\.621,00 R\$ 1\.621,00 ?Igual/);
  assert.match(t, /ambiente de teste tem usado IBS 0,05% \+ 0,05% e CBS 11,2% \(estimativa antiga de 2027\)\. Não é erro do EmiteJá e a nota não foi alterada/);
  assert.equal(await conf.locator("tr.dif").count(), 6);
  await print(conf, "etapa7-notas-conferencia-ibscbs.png");
  const xmlDepois = await (await fetch(`${URLBASE}/xml/${await botao.getAttribute("data-conferir-ibscbs")}?t=${TOKEN}&e=${encodeURIComponent(ativa)}`)).text();
  assert.equal(xmlDepois, xmlAntes);                                 // a nota não foi alterada
  // DANFSe pelo histórico
  const [aba] = await Promise.all([pg.context().waitForEvent("page"), pg.locator("#h-body a", { hasText: /^DANFSe$/ }).first().click()]);
  await aba.waitForLoadState("load");
  assert.match(await aba.locator("body").innerText(), /DANFSe v2\.0[\s\S]*TOMADOR FICTICIO DE TESTE LTDA/);
  await aba.close();
  // Clientes: o tomador da nota entrou no cadastro
  await pg.click('nav.menu button[data-p="p-cli"]');
  await pg.locator("#p-cli", { hasText: "TOMADOR FICTICIO DE TESTE LTDA" }).waitFor();
  // Lote do mês abre normalmente
  await pg.click('nav.menu button[data-p="p-lote"]');
  await pg.locator("#l-comp").waitFor();
  assert.deepEqual(erros, []);
  await ctx.close();
});

test("Conferência IBS/CBS de nota sem IBS/CBS calculado: diz que não há o que comparar", pular, async () => {
  gov.ibsNota = "";
  const antes = new Set(Object.values(await api("/api/notas")).map((n) => n.chave));
  const r = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: { descricao: "SERVICO", retencao: 1, valor: 100, competencia: "2026-12-08", toma: { doc: "11222333000181", nome: "TOMADOR", cMun: "3106200", cep: "30130000", logradouro: "RUA DE TESTE", numero: "1", bairro: "CENTRO" } } });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const nota = Object.values(await api("/api/notas")).find((n) => n.tipo === "nfse" && n.status === "autorizada" && !antes.has(n.chave));
  const c = await api(`/api/nfse/conferir-ibscbs?chave=${nota.chave}&e=${encodeURIComponent(ativa)}`);
  assert.equal(c.comparacao, null); assert.equal(c.semIbsCbs, true);
  gov.ibsNota = IBS_NOTA_TESTE;
});

test("Local da prestação sem município cadastrado: 'Não informado'; trocar de empresa não mexe nas seções nem nos campos", pular, async () => {
  // empresa B, sem município na Configuração e sem classificação IBS/CBS
  const idA = ativa;
  await api("/api/empresas/nova", {});
  const est = await api("/api/empresa", { empresa: { cnpj: "11222333000181", razao: "EMPRESA B SEM MUNICIPIO", crt: 1, regIbsCbs: "1", pTotTribSN: "0", cTribNac: "171901", cMun: "" } });
  assert.ok(est.ok, est.erro);
  const idB = est.ativa;                                              // a pasta é renomeada pelo CNPJ ao salvar
  assert.notEqual(idB, idA);
  await api("/api/empresas/usar", { id: idA });

  const { pg, erros, ctx } = await telaNfse();
  await pg.fill("#s-comp-data", "2026-12-01"); await pg.fill("#s-valor", "1.621,00"); await pg.fill("#s-desc", "SERVICO DIGITADO");
  await abrirSecao(pg, 2); await pg.fill("#s-nome", "CLIENTE DIGITADO");
  await abrirSecao(pg, 5);
  assert.match(await pg.locator("#s-ver-local").innerText(), /^1501402 \(município do prestador, da Configuração\)$/);
  // conferência aberta em Notas (de outra tela) some na troca
  await pg.evaluate(() => { document.getElementById("h-ibscbs").textContent = "painel da empresa A"; });
  const abertasAntes = await pg.locator("#p-nfse details.secao").evaluateAll((ds) => ds.map((d) => d.open));

  await pg.selectOption("#emp-sel", idB);
  await pg.locator("#s-ver-local", { hasText: "Não informado" }).waitFor();
  const local = await pg.locator("#s-ver-local").innerText();
  assert.match(local, /^Não informado\. O município da empresa não está confirmado/);
  assert.doesNotMatch(local, /Belém|município do prestador/);
  assert.match(await pg.locator("#s-res-5").innerText(), /local não informado/);
  assert.equal(await pg.locator("#s-ver-ctm").innerText(), "não informado");          // dados da empresa B, não da A
  await pg.waitForFunction(() => document.querySelector("#s-rtc [data-situacao]")?.textContent === "Com pendências"); // prévia refeita com B (sem classificação)
  assert.match(await pg.locator("#s-res-4").innerText(), /^Com pendências/);
  assert.equal(await pg.locator("#h-ibscbs").innerText(), "");
  // seções: mesma preferência do computador; campos digitados continuam como estavam
  assert.deepEqual(await pg.locator("#p-nfse details.secao").evaluateAll((ds) => ds.map((d) => d.open)), abertasAntes);
  assert.equal(await pg.inputValue("#s-valor"), "1.621,00");
  assert.equal(await pg.inputValue("#s-desc"), "SERVICO DIGITADO");
  assert.equal(await pg.inputValue("#s-nome"), "CLIENTE DIGITADO");
  assert.equal(await pg.inputValue("#s-comp-data"), "2026-12-01");
  await print(pg.locator('#p-nfse details.secao[data-secao="5"]'), "etapa7c-local-nao-informado.png");

  // a DPS da empresa B continua como sempre foi (padrão antigo 1501402), sem município inventado pela tela
  const cfgB = await api("/api/estado");
  assert.equal(cfgB.empresa.cMun || "", "");

  // volta para A: local confirmado de novo, seções iguais
  await pg.selectOption("#emp-sel", idA);
  await pg.locator("#s-ver-local", { hasText: "1501402 (município do prestador" }).waitFor();
  assert.deepEqual(await pg.locator("#p-nfse details.secao").evaluateAll((ds) => ds.map((d) => d.open)), abertasAntes);
  assert.equal(await pg.inputValue("#s-valor"), "1.621,00");
  assert.deepEqual(erros, []);
  await ctx.close();
});
