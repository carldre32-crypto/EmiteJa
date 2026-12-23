// Visualização da NFS-e antes do envio: mesma DPS da emissão, nos dois ambientes, sem enviar, gravar nem numerar.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao, declararReducao } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const PRINTS = process.env.EMITEJA_PRINTS || "";
const EMPRESA = { regEspTrib: "0", pTotTribFed: "0", pTotTribEst: "0", pTotTribMun: "0", cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, regIbsCbs: "1", pTotTribSN: "0", cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA TESTE", numero: "1", bairro: "MARCO", cep: "66093675", cMun: "1501402",
  cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: "2" };
const DADOS = { toma: { doc: "11222333000181", nome: "CLIENTE <b>DE</b> TESTE & CIA", cMun: "1501402", cep: "66010000", logradouro: "RUA A", numero: "1", bairro: "CENTRO" }, descricao: "ASSESSORIA CONTABIL", valor: 1000, retencao: 1, competencia: "2026-12-01" };
let srv, prog, URLBASE, TOKEN, api, ativa, nav;
const ver = (tpAmb, d = {}, mais = {}) => api("/api/nfse/visualizar", { empresa: ativa, tpAmb, dados: { ...DADOS, ...d }, ...mais });
const texto = (h) => h.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|").replace(/\u00a0/g, " ");

before(async () => {
  srv = await emissorFalso();
  ({ prog, URLBASE, TOKEN, api } = await abrirPrograma(srv));
  const c = await api("/api/certificado", { pfxBase64: pfxDeTeste(), senha: "teste" }); assert.ok(c.ok, c.erro);
  const e = await api("/api/empresa", { empresa: EMPRESA }); assert.ok(e.ok, e.erro); ativa = e.ativa;
  gov.recebidos = []; gov.modo = "normal";
  if (chromium) nav = await chromium.launch();
});
after(async () => { if (prog) prog.kill(); if (srv) srv.close(); if (nav) await nav.close(); });

test("Teste e produção: folha com os dados da nota, marcada como prévia, e nada enviado", async () => {
  const antes = await api("/api/estado");
  for (const amb of [1, 2]) {
    const r = await ver(amb); assert.ok(r.ok, r.erro);
    const t = texto(r.html);
    assert.match(t, /PRÉVIA: NOTA AINDA NÃO ENVIADA/);
    assert.match(r.html, /<div class="marca"[^>]*>PRÉVIA<\/div>/);
    assert.ok(!r.html.includes('class="qr"'), "sem QR Code");
    assert.match(t, new RegExp(`Tipo de Ambiente: ${amb}\\|`));
    assert.match(t, /CLIENTE &lt;b&gt;DE&lt;\/b&gt; TESTE &amp; CIA/);
    assert.match(t, /VALOR LÍQUIDO DA NFS-e\|R\$ 1\.000,00/);
    // Simples com IBS/CBS no DAS: a classificação vai na nota, mas sem alíquota, redução nem valor do regime regular
    assert.match(t, /200 \/ 200052/);
    assert.match(t, /Valor Total Apurado - CBS\|-/); assert.match(t, /Red\. Alíquota CBS\|-\|/); assert.doesNotMatch(t, /30,00 %/);
    assert.match(t, /VALOR LÍQUIDO DA NFS-e \+ IBS\/CBS\|R\$ 1\.000,00/);
    assert.match(r.previa.noDas, /PGDAS/);
    assert.equal(r.situacao, "ok", r.mensagens.join(" "));
  }
  assert.equal(gov.recebidos.length, 0);
  const depois = await api("/api/estado");
  assert.deepEqual(depois.nfse, antes.nfse);
  assert.deepEqual(depois.notas, antes.notas);
});

test("ISS retido entra no líquido; jan/2027 não inventa IBS/CBS; dado que falta dá erro", async () => {
  const ret = texto((await ver(1, { retencao: 2, aliquota: 5 })).html);
  assert.match(ret, /ISSQN Apurado\|R\$ 50,00/);
  assert.match(ret, /VALOR LÍQUIDO DA NFS-e\|R\$ 950,00/);
  const jan = await ver(1, { competencia: "2027-01-05" });
  assert.match(texto(jan.html), /Valor Total Apurado - CBS\|-/);
  assert.doesNotMatch(texto(jan.html), /30,00 %/);
  // empresa fora do Simples, com o direito à redução declarado, tem a conta; em jan/2027 só o percentual, com o aviso da transição
  assert.ok((await api("/api/empresa", { empresa: { ...EMPRESA, crt: 3 } })).ok);
  const semDecl = await ver(2);
  assert.equal(semDecl.situacao, "bloquear"); assert.match(semDecl.mensagens.join(" "), /não há declaração.*art\. 127/); assert.doesNotMatch(texto(semDecl.html), /30,00 %/);
  assert.ok((await declararReducao(api, ativa)).ok);
  const reg = texto((await ver(2)).html);
  assert.match(reg, /Valor Total Apurado - CBS\|R\$ 6,30/); assert.match(reg, /Valor Total Apurado - IBS\|R\$ 0,70/);  // 0,9% e 0,1% com redução de 30%
  const janReg = await ver(2, { competencia: "2027-01-05" });
  assert.match(texto(janReg.html), /Red\. Alíquota CBS\|30,00 % \/ 30,00 % \/ 30,00 %/);
  assert.ok(janReg.avisos.some((a) => /período de transição/.test(a)));
  assert.ok((await api("/api/empresa", { empresa: EMPRESA })).ok);
  // competência futura: a folha abre com o aviso, mas o envio é barrado nos dois ambientes (E0015)
  const amanha = new Date(Date.now() + 21 * 3600e3).toISOString().slice(0, 10);
  const fut = await ver(1, { competencia: amanha });
  assert.ok(fut.html); assert.equal(fut.situacao, "bloquear"); assert.match(fut.mensagens[0], /é futura.*E0015/);
  for (const amb of [1, 2]) {
    const em = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: amb, confirmarProducao: true, dados: { ...DADOS, competencia: amanha } });
    assert.equal(em.ok, false); assert.match(em.erro, /^Nenhuma nota foi enviada\..*E0015/);
  }
  assert.ok(!(await ver(1, { competencia: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) })).mensagens.some((m) => /futura/.test(m)), "hoje pode");
  const falta = await ver(1, { descricao: "" });
  assert.equal(falta.ok, false); assert.match(falta.erro, /descrição do serviço/);
  assert.equal((await ver(3)).ok, false);
  assert.equal((await ver(1, {}, { substituir: { chave: "nao-existe" } })).ok, false);
  assert.equal(gov.recebidos.length, 0);
});

test("NFS-e: Revisar e emitir mostra a folha e a redução; só libera a emissão com a prévia pronta", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1400 }, deviceScaleFactor: 2 });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message));
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]');
  const q = pg.locator("#s-confirm"), emitir = q.locator("button.primary");
  await pg.click("#s-go");
  await q.getByText("Falta preencher").waitFor();  // sem dados: o motivo aparece e o botão fica travado
  assert.equal(await emitir.isDisabled(), true);
  await pg.fill("#s-comp-data", "2026-12-01"); await pg.fill("#s-valor", "1.000,00"); await pg.fill("#s-desc", DADOS.descricao);
  await abrirSecao(pg, 2); await pg.fill("#s-doc", DADOS.toma.doc); await pg.fill("#s-nome", "CLIENTE DE TESTE LTDA");
  for (const [id, v] of Object.entries({ "s-cep": "66010000", "s-log": "RUA A", "s-num": "1", "s-bairro": "CENTRO", "s-cmun": "1501402" })) await pg.fill("#" + id, v);
  for (const [b, nome, prod] of [["#env-h", "teste", false], ["#env-p", "producao", true]]) {
    await pg.click(b);
    await pg.click("#s-go");
    await pg.frameLocator("#s-confirm iframe").getByText("CLIENTE DE TESTE LTDA").waitFor();
    const red = q.locator("[data-reducao]"), tRed = (await red.innerText()).replace(/\u00a0/g, " ");
    assert.match(tRed, /IBS\/CBS pelo DAS: sem redução e sem valor por fora/);
    assert.match(tRed, /200052 \(Prestação de serviços de profissões intelectuais\) vai na nota só para identificar o serviço/);
    assert.doesNotMatch(await q.innerText(), /redução de 30/i);
    assert.equal(await emitir.isDisabled(), true);                       // falta confirmar o serviço, nos dois ambientes
    assert.match(await q.innerText(), /Confirmo o serviço prestado: 171901 .*NBS 113022100 · cClassTrib 200052 · cIndOp 100301/);
    await q.locator("[data-servico]").check();
    assert.equal(await emitir.isDisabled(), prod);
    if (prod) { await q.locator('input[type="checkbox"]:not([data-servico])').check(); assert.equal(await emitir.isDisabled(), false); }
    if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await pg.waitForTimeout(500); await q.screenshot({ path: path.join(PRINTS, `revisar-${nome}.png`) }); }
  }
  // empresa fora do Simples (regime regular): a redução aparece com percentual, motivo, base legal e valor
  await pg.evaluate(() => { document.querySelector("#s-confirm").replaceChildren(); });
  assert.ok((await api("/api/empresa", { empresa: { ...EMPRESA, crt: 3 } })).ok);
  await pg.click("#s-go");
  await pg.frameLocator("#s-confirm iframe").getByText("CLIENTE DE TESTE LTDA").waitFor();
  const red = q.locator("[data-reducao]"), tRed = (await red.innerText()).replace(/\u00a0/g, " ");
  assert.match(tRed, /Redução de 30,00% no IBS e na CBS/);
  assert.match(tRed, /profissões intelectuais \(cClassTrib 200052\)\. Base legal: LC 214\/2025, Art\. 127/);
  assert.match(tRed, /R\$ 10,00 sem a redução, R\$ 7,00 com ela \(menos R\$ 3,00\)/);
  assert.match(await red.locator("a").getAttribute("href"), /\/api\/lc214\/pdf\?c=200052.*#page=66/);
  assert.ok((await api("/api/empresa", { empresa: EMPRESA })).ok);
  // nota que seria barrada (competência futura): mostra o motivo e não libera, nem com a caixa marcada
  await pg.fill("#s-comp-data", new Date(Date.now() + 21 * 3600e3).toISOString().slice(0, 10));
  await pg.click("#s-go");
  await q.getByText("Assim esta nota não sai").waitFor();
  assert.equal(await q.locator("[data-servico]").count(), 0);
  await q.locator('input[type="checkbox"]').check();
  assert.equal(await emitir.isDisabled(), true);
  assert.equal(gov.recebidos.length, 0);
  assert.deepEqual(erros, []);
  await pg.close();
});

test("Lote do mês: cada NFS-e tem o botão e mostra a folha da cópia, com a competência nova", pular, async () => {
  const n = await api("/api/nfse/emitir", { empresa: ativa, tpAmb: 2, dados: { ...DADOS, competencia: new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10) } });
  assert.equal(n.status, "autorizada", n.erro || n.motivo);
  const enviados = gov.recebidos.length;
  const pg = await nav.newPage();
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-lote"]');
  await pg.fill("#l-mes", new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 7));
  await pg.fill("#l-comp", "2027-03-10"); await pg.locator("#l-comp").dispatchEvent("change");
  await pg.click("#l-buscar");
  await pg.locator("#l-lista").getByRole("button", { name: "Visualizar a nota" }).click();
  await pg.frameLocator("dialog[data-visualizar] iframe").getByText("10/03/2027").waitFor();
  assert.equal(gov.recebidos.length, enviados);
  await pg.close();
});

test("NF-e de produto: folha marcada como prévia nos dois ambientes, sem chave, sem gravar", async () => {
  const e = await api("/api/empresa", { empresa: { ...EMPRESA, ie: "151234567", natOp: "Venda de mercadoria", cfop: "5102", csosn: "102", cstPis: "07", cstCofins: "07" } }); assert.ok(e.ok, e.erro);
  const dados = { dest: { doc: "11222333000181", nome: "CLIENTE & CIA", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belem", uf: "PA", cMun: "1501402", cep: "66000000" },
    itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", origem: "0", qtd: 3, vu: 10.5 }], pagamento: "17", frete: 9, presenca: 1, consumidorFinal: 1 };
  const antes = await api("/api/estado");
  for (const amb of [1, 2]) {
    const r = await api("/api/nfe/visualizar", { empresa: ativa, tpAmb: amb, dados }); assert.ok(r.ok, r.erro);
    const t = texto(r.html);
    assert.match(t, /PRÉVIA\|NOTA AINDA NÃO ENVIADA/);
    assert.match(t, /Chave de acesso\|Gerada na emissão/);
    assert.ok(!/\d{4} \d{4} \d{4} \d{4}/.test(t) && !r.html.includes("<svg"), "sem chave nem código de barras");
    assert.match(t, /Total da nota\|31,50/);
    assert.match(t, amb === 1 ? /CLIENTE &amp; CIA/ : /AMBIENTE DE HOMOLOGACAO/);
  }
  const falta = await api("/api/nfe/visualizar", { empresa: ativa, tpAmb: 1, dados: {} });
  assert.equal(falta.ok, false); assert.match(falta.erro, /Falta preencher/);
  const depois = await api("/api/estado");
  assert.deepEqual([depois.nfe, depois.notas], [antes.nfe, antes.notas]);
});

test("NF-e: Revisar e emitir mostra a folha e só libera a emissão com a prévia pronta", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message)); pg.on("dialog", (d) => d.accept());
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfe"]');
  await pg.click("#env-p");
  const q = pg.locator("#n-confirm"), emitir = q.locator("button.primary");
  await pg.click("#n-go");
  await q.getByText("Falta preencher").waitFor();
  assert.equal(await emitir.isDisabled(), true);
  for (const [id, v] of Object.entries({ "n-doc": "11222333000181", "n-nome": "CLIENTE DE TESTE LTDA", "n-log": "RUA A", "n-num": "1", "n-bairro": "CENTRO", "n-mun": "Belem", "n-uf": "PA", "n-cmun": "1501402" })) await pg.fill("#" + id, v);
  const inp = pg.locator("#n-items input");
  const rotulos = await inp.evaluateAll((xs) => xs.map((x) => x.closest("label")?.innerText || ""));
  for (const [re, v] of [[/Descri|Produto/i, "CADERNO"], [/NCM/i, "48202000"], [/Qtd|Quant/i, "3"], [/unit/i, "10,50"]]) {
    const k = rotulos.findIndex((r) => re.test(r)); assert.ok(k >= 0, `${re} em ${rotulos}`); await inp.nth(k).fill(v);
  }
  await pg.selectOption('#n-items [data-f="origem"]', "0");
  for (const [id, v] of [["n-pag", "17"], ["n-pres", "1"], ["n-frete", "9"], ["n-final", "1"]]) { assert.equal(await pg.locator("#" + id).inputValue(), "", id); await pg.selectOption("#" + id, v); }
  await pg.click("#n-go");
  await pg.frameLocator("#n-confirm iframe").getByText("CLIENTE DE TESTE LTDA").waitFor();
  assert.equal(await emitir.isDisabled(), true);
  await q.locator('input[type="checkbox"]').check();
  assert.equal(await emitir.isDisabled(), false);
  if (PRINTS) { await pg.waitForTimeout(500); await q.screenshot({ path: path.join(PRINTS, "revisar-nfe.png") }); }
  assert.deepEqual(erros, []);
  await pg.close();
});
