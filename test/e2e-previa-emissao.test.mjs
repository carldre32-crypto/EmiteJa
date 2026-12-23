// A emissão usa exatamente o que a prévia mostrou, pede a confirmação do serviço e respeita a declaração do direito à
// redução; NF-e do regime regular não sai em produção. Programa empacotado + Emissor Nacional falso.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, declararReducao, emMeses } from "./e2e-comum.mjs";

const PRINTS = process.env.EMITEJA_PRINTS || "";
const EMPRESA = { natOp: "Venda de mercadoria", cfop: "5102", csosn: "102", cstPis: "07", cstCofins: "07", regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0", cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA TESTE", numero: "1", bairro: "MARCO", cep: "66093675", cMun: "1501402",
  cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: "2", ie: "151234567", csosn: "102", municipio: "Belem", uf: "PA" };
const DADOS = { toma: { doc: "11222333000181", nome: "CLIENTE DE TESTE", cMun: "1501402", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" }, descricao: "ASSESSORIA CONTABIL", valor: 1000, retencao: 1, competencia: "2026-12-01" };
const NFE = { dest: { doc: "11222333000181", nome: "CLIENTE & CIA", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belem", uf: "PA", cMun: "1501402", cep: "66000000" },
  itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", origem: "0", qtd: 3, vu: 10.5 }], pagamento: "17", frete: 9, presenca: 1, consumidorFinal: 1 };
let srv, prog, URLBASE, TOKEN, BASE, api, ativa, nav;
const cfg = () => JSON.parse(fs.readFileSync(path.join(BASE, "dados", "empresas", ativa, "config.json"), "utf8")).empresa;
const salvar = async (mais = {}) => { const e = await api("/api/empresa", { empresa: { ...EMPRESA, ...mais } }); assert.ok(e.ok, e.erro); ativa = e.ativa; };
const ver = (tpAmb = 2, dados = DADOS) => api("/api/nfse/visualizar", { empresa: ativa, tpAmb, dados });
const NA_NOTA = { profissaoListada: true, prestadoPelosSocios: true }; // requisitos do 200052 que dependem do serviço da nota
const emitir = (mais, dados = DADOS) => api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados, semPrevia: true, requisitosNota: NA_NOTA, ...mais });
// tudo menos o que muda a cada envio (número, Id, hora) e a assinatura
const conteudo = (xml) => xml.match(/<infDPS[\s\S]*<\/infDPS>/)[0].replace(/ Id="[^"]*"/, "").replace(/<(nDPS|dhEmi)>[^<]*<\/\1>/g, "");

before(async () => {
  srv = await emissorFalso();
  ({ BASE, prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" }); assert.ok(c.ok, c.erro);
  await salvar();
  gov.recebidos = []; gov.modo = "normal"; gov.emit = null;
  if (chromium) nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

test("Emissão só com a prévia destes dados e o serviço confirmado; a DPS enviada é a da prévia", async () => {
  const proximo = (await api("/api/estado")).nfse.proximo[2];
  assert.equal((await emitir({})).codigo, "previa-ausente");
  const v = await ver(); assert.ok(v.ok, v.erro);
  assert.match(v.chave, /^[0-9a-f]{64}$/);
  assert.match(v.servico.texto, /^171901 Contabilidade.* · NBS 113022100 · cClassTrib 200052 · cIndOp 100301 · prestado em Belém\/PA · ISS não retido$/);
  assert.equal((await ver()).chave, v.chave);                                   // mesmos dados, mesma chave
  const semServico = await emitir({ previa: v.chave });
  assert.equal(semServico.codigo, "confirmar-servico"); assert.match(semServico.erro, /Confirme que o serviço prestado é este: 171901/);
  assert.equal((await emitir({ previa: v.chave, confirmarServico: "sim" })).codigo, "confirmar-servico");
  // qualquer dado mudado depois da prévia derruba a chave
  for (const d of [{ valor: 1001 }, { descricao: "OUTRO SERVICO" }, { competencia: "2026-12-02" }, { retencao: 2 }, { cNBS: "113021100" }, { toma: { ...DADOS.toma, numero: "2" } }, { observacoes: "x" }])
    assert.match((await emitir({ previa: v.chave, confirmarServico: true }, { ...DADOS, ...d })).erro, /^Nenhuma nota foi enviada\./, JSON.stringify(d));
  // a Configuração também
  await salvar({ pTotTribSN: "6" });
  assert.equal((await emitir({ previa: v.chave, confirmarServico: true })).codigo, "previa-mudou");
  await salvar({ pTotTribSN: "0" });
  // a prévia do outro ambiente não serve
  assert.equal((await emitir({ previa: (await ver(1)).chave, confirmarServico: true })).codigo, "previa-mudou");
  assert.equal(gov.recebidos.length, 0);
  assert.equal((await api("/api/estado")).nfse.proximo[2], proximo);             // nenhum número gasto
  const r = await emitir({ previa: v.chave, confirmarServico: true });
  assert.equal(r.status, "autorizada", r.erro || r.motivo);
  const xml = conteudo(gov.recebidos.at(-1).xml);
  for (const [t, x] of [["vServ", "1000.00"], ["dCompet", "2026-12-01"], ["cClassTrib", "200052"], ["cIndOp", "100301"], ["cNBS", "113022100"]]) assert.match(xml, new RegExp(`<${t}>${x}</${t}>`));
  const reg = Object.values(await api("/api/notas")).find((n) => n.chave === r.chave);
  assert.equal(reg.servicoConfirmado.texto, v.servico.texto); assert.match(reg.servicoConfirmado.por, / em /); assert.ok(reg.servicoConfirmado.em);
  assert.equal(reg.reducaoAplicada, undefined);                                  // Simples puro: nenhuma redução aplicada
});

test("Declaração: só pelo endereço próprio, com histórico; regime regular emite com ela e guarda uma cópia na nota", async () => {
  await salvar({ crt: 3 });
  const antes = gov.recebidos.length;
  assert.match((await emitir({ previa: "x", confirmarServico: true })).erro, /não há declaração/);
  // vinda do formulário da empresa, a declaração é ignorada
  await salvar({ crt: 3, beneficios: [{ cClassTrib: "200052", inicio: "2020-01-01", fim: "2030-12-31" }] });
  assert.equal(cfg().beneficios, undefined); assert.equal((await api("/api/estado")).empresa.beneficios.length, 0);
  const falta = await declararReducao(api, ativa, { requisitos: { sociosHabilitados: true } });
  assert.equal(falta.ok, false); assert.match(falta.erro, /falta confirmar 5 requisito/);
  assert.equal((await declararReducao(api, "outra")).ok, false);
  const ok = await declararReducao(api, ativa); assert.ok(ok.ok, ok.erro);
  assert.equal(ok.beneficio.atual.responsavel, "Contador de Teste"); assert.ok(!ok.avisosConfig.some((a) => a.campo === "beneficio"));
  await salvar({ crt: 3 });
  assert.equal(cfg().beneficiosMarca.n, 1);                                      // salvar a empresa não apaga a declaração
  const v = await ver(); assert.equal(v.situacao, "ok", v.mensagens.join(" ")); assert.equal(v.servico.reducao, true);
  const r = await emitir({ previa: v.chave, confirmarServico: true });
  assert.equal(r.status, "autorizada", r.erro || r.motivo); assert.equal(gov.recebidos.length, antes + 1);
  const reg = Object.values(await api("/api/notas")).find((n) => n.chave === r.chave);
  assert.deepEqual([reg.reducaoAplicada.cClassTrib, reg.reducaoAplicada.reducao.cbs, reg.reducaoAplicada.responsavel, reg.reducaoAplicada.requisitos.length], ["200052", 30, "Contador de Teste", 6]);
  // renovar guarda a anterior; retirar volta a bloquear; a chave da prévia antiga não vale mais
  assert.ok((await declararReducao(api, ativa, { fim: emMeses(6) })).ok);
  assert.equal((await emitir({ previa: v.chave, confirmarServico: true })).codigo, "previa-mudou");
  assert.ok((await api("/api/empresa/beneficio", { empresa: ativa, cClassTrib: "200052", remover: true })).ok);
  assert.deepEqual((await api("/api/estado")).beneficio.historico.map((l) => l.acao), ["declarar", "declarar", "retirar"]);
  assert.match((await ver()).mensagens.join(" "), /não há declaração/);
  await salvar();
});

test("Lote: cada NFS-e traz a chave e o serviço; a que não pode sair vem com o motivo", async () => {
  const { itens } = await api("/api/nfse/regra-ibscbs", { empresa: ativa, tpAmb: 2, itens: [DADOS, { ...DADOS, toma: { doc: DADOS.toma.doc, nome: "X" } }, { ...DADOS, retencao: 1, valor: 0 }, { ...DADOS, competencia: "2099-01-01" }] });
  assert.equal(itens[0].previa, (await ver()).chave); assert.match(itens[0].servico.texto, /^171901/);
  assert.deepEqual(itens.map((i) => i.situacao), ["ok", "bloquear", "bloquear", "bloquear"]);
  assert.match(itens[1].mensagens.join(" "), /E0239/); assert.match(itens[2].mensagens.join(" "), /valor do serviço/); assert.match(itens[3].mensagens.join(" "), /futura/);
});

test("NF-e: regime regular bloqueado em produção (no teste, aviso); sem a prévia destes dados nenhuma sai", async () => {
  const nfe = (rota, tpAmb, mais = {}) => api(`/api/nfe/${rota}`, { empresa: ativa, tpAmb, dados: NFE, confirmarProducao: true, semPrevia: true, ...mais });
  const v = await nfe("visualizar", 1); assert.equal(v.situacao, "ok", v.erro); assert.equal((await nfe("visualizar", 1)).chave, v.chave);
  assert.equal((await nfe("emitir", 1)).codigo, "previa-ausente");
  assert.equal((await nfe("emitir", 1, { previa: v.chave, dados: { ...NFE, itens: [{ ...NFE.itens[0], qtd: 4 }] } })).codigo, "previa-mudou");
  await salvar({ crt: 3, cstIcms: "00", aliqIcms: "19", cstPis: "01", aliqPis: "0,65", cstCofins: "01", aliqCofins: "3" });
  const p = await nfe("visualizar", 1), t = await nfe("visualizar", 2);
  assert.equal(p.situacao, "bloquear", p.erro); assert.match(p.mensagens[0], /grupo IBS\/CBS da NF-e.*art\. 1º, I/);
  assert.equal(t.situacao, "ok"); assert.match(t.avisos.join(" "), /Em produção esta nota não sai/);
  assert.match((await nfe("emitir", 1, { previa: p.chave })).erro, /^Nenhuma nota foi enviada\. .*grupo IBS\/CBS/);
  assert.equal(Object.values(await api("/api/notas")).filter((n) => n.tipo === "nfe").length, 0);
  await salvar();
});

test("Tela: declaração em Configuração, regime do servidor na página e imposto previsto só com o direito", { skip: !chromium && "Playwright não instalado" }, async () => {
  await salvar({ crt: 3 });
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1200 }, deviceScaleFactor: 2 });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  const previsto = async () => { await pg.click('nav.menu button[data-p="p-nfse"]'); await pg.fill("#s-comp-data", "2027-03-10"); await pg.fill("#s-valor", "1.000,00"); return (await pg.locator("#s-prev").evaluate((e) => e.textContent)).replace(/\u00a0/g, " "); };
  let t = await previsto();
  assert.match(t, /CBS 10,4%/); assert.match(t, /falta a declaração do direito/); assert.doesNotMatch(t, /Redução de 30%/);
  await pg.fill("#s-comp-data", "2027-01-10");
  assert.match(await pg.locator("#s-prev").evaluate((e) => e.textContent), /estão em transição/);
  await pg.click('nav.menu button[data-p="p-cfg"]');
  const b = pg.locator("#e-ben"); await b.locator("#ben-salvar").waitFor();
  assert.equal(await b.locator("[data-requisito]").count(), 7);
  await pg.fill("#ben-resp", "Contadora Fulana de Tal"); await pg.fill("#ben-crc", "CRC-PA 012345/O-7"); await pg.fill("#ben-de", "2026-01-01"); await pg.fill("#ben-ate", emMeses(11));
  await pg.click("#ben-salvar");
  await b.getByText("falta confirmar 6 requisito").waitFor();
  for (const id of ["profissaoListada", "sociosHabilitados", "semSocioPj", "naoSociaDePj", "semOutraAtividade", "prestadoPelosSocios"]) await b.locator(`[data-requisito="${id}"]`).check();
  if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await b.screenshot({ path: path.join(PRINTS, "declaracao.png") }); }
  await pg.click("#ben-salvar");
  await b.locator("[data-declaracao]").waitFor();
  assert.match(await b.innerText(), /Declarado por Contadora Fulana de Tal \(CRC-PA 012345\/O-7\), válido de 01\/01\/2026 a /);
  t = await previsto();
  assert.match(t, /Redução de 30%/); assert.match(t, /CBS 7,28%/);
  // qualquer redução da lei: requisitos próprios, declaração em separado e a Configuração sem mudança
  await pg.click('nav.menu button[data-p="p-cfg"]');
  assert.match(await pg.locator("#ben-sel optgroup").first().getAttribute("label"), /Do NBS/);
  await pg.selectOption("#ben-sel", "200029"); await b.locator('[data-requisito="servicoAnexoIII"]').waitFor();
  assert.equal(await b.locator("[data-requisito]").count(), 1); assert.match(await b.innerText(), /Ver na lei: LC 214\/2025, Art\. 130/);
  if (PRINTS) await b.screenshot({ path: path.join(PRINTS, "reducao-escolhida.png") });
  await b.locator('[data-requisito="servicoAnexoIII"]').check();
  await pg.fill("#ben-resp", "Contadora Fulana de Tal"); await pg.fill("#ben-crc", "CRC-PA 012345/O-7"); await pg.fill("#ben-de", "2026-01-01"); await pg.fill("#ben-ate", emMeses(6));
  await pg.click("#ben-salvar"); await b.getByText(`Declaradas nesta empresa: 200029 (de 01/01/2026 a ${emMeses(6).split("-").reverse().join("/")}); 200052`).waitFor();
  assert.equal(await pg.inputValue("#ben-sel"), "200029"); assert.equal(cfg().cClassTrib, "200052"); assert.equal(await pg.inputValue("#e-cClassTrib"), "200052");
  await pg.selectOption("#ben-sel", "410030"); await b.getByText("não pode ser declarado nem usado fora do DAS").waitFor();
  assert.equal(await pg.locator("#ben-salvar").isVisible(), false);
  // campos do sublimite: só para o CRT 2
  await pg.click('nav.menu button[data-p="p-cfg"]');
  assert.equal(await pg.locator("#e-sublimiteDesde").isVisible(), false);
  await pg.selectOption("#e-crt", "2"); assert.equal(await pg.locator("#e-sublimiteDesde").isVisible(), true);
  await pg.selectOption("#e-crt", "1"); assert.equal(await pg.locator("#e-sublimiteDesde").isVisible(), false); assert.equal(await pg.inputValue("#e-cAtvSN"), "");
  if (PRINTS) await pg.selectOption("#e-crt", "2"), await pg.waitForTimeout(500), await pg.locator("#e-rtc").screenshot({ path: path.join(PRINTS, "regime.png") });
  assert.deepEqual(erros, []);
  await pg.close();
});
