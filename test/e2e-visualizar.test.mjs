// Visualização da NFS-e antes do envio: mesma DPS da emissão, nos dois ambientes, sem enviar, gravar nem numerar.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, CNPJ, gov, emissorFalso, pfxDeTeste, abrirPrograma, abrirSecao } from "./e2e-comum.mjs";

const pular = { skip: !chromium && "Playwright não instalado" };
const PRINTS = process.env.EMITEJA_PRINTS || "";
const EMPRESA = { cnpj: CNPJ, razao: "EMPRESA DE TESTE", crt: 1, cTribNac: "171901", cNBS: "113022100", logradouro: "AVENIDA TESTE", numero: "1", bairro: "MARCO", cep: "66093675", cMun: "1501402",
  cstIbsCbs: "200", cClassTrib: "200052", cIndOp: "100301", aliqIss: "2" };
const DADOS = { toma: { doc: "11222333000181", nome: "CLIENTE <b>DE</b> TESTE & CIA" }, descricao: "ASSESSORIA CONTABIL", valor: 1000, retencao: 1, competencia: "2026-12-01" };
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
    assert.match(t, /Valor Total Apurado - CBS\|R\$ 6,30/);  // 0,9% com redução de 30%
    assert.match(t, /Valor Total Apurado - IBS\|R\$ 0,70/);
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
  assert.match(texto(jan.html), /Red\. Alíquota CBS\|30,00 % \/ 30,00 % \/ 30,00 %/);  // o percentual não depende da alíquota
  assert.ok(jan.avisos.some((a) => /período de transição/.test(a)));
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

test("Tela: o botão abre a folha nos dois ambientes, também no quadro de confirmação", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message)); pg.on("dialog", (d) => d.accept());
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfse"]');
  await pg.click("#s-ver");
  await pg.locator("#s-result .err").waitFor();
  await pg.fill("#s-comp-data", "2026-12-01"); await pg.fill("#s-valor", "1.000,00"); await pg.fill("#s-desc", DADOS.descricao);
  await abrirSecao(pg, 2); await pg.fill("#s-doc", DADOS.toma.doc); await pg.fill("#s-nome", "CLIENTE DE TESTE LTDA");
  for (const [b, nome, t] of [["#env-h", "teste", /teste \(sem valor fiscal\)/], ["#env-p", "producao", /PRODUÇÃO/]]) {
    await pg.click(b);
    await pg.click("#s-ver");
    const dlg = pg.locator("dialog[data-visualizar]");
    await dlg.waitFor();
    assert.match(await dlg.locator("h3").innerText(), t);
    const red = dlg.locator("[data-reducao]");
    const tRed = (await red.innerText()).replace(/\u00a0/g, " ");
    assert.match(tRed, /Redução de 30,00% no IBS e na CBS/);
    assert.match(tRed, /profissões intelectuais \(cClassTrib 200052\)\. Base legal: LC 214\/2025, Art\. 127/);
    assert.match(tRed, /R\$ 10,00 sem a redução, R\$ 7,00 com ela \(menos R\$ 3,00\)/);
    assert.match(await red.locator("a").getAttribute("href"), /\/api\/lc214\/pdf\?c=200052.*#page=66/);
    const folha = pg.frameLocator("dialog[data-visualizar] iframe");
    await folha.getByText("CLIENTE DE TESTE LTDA").waitFor();
    if (PRINTS) { fs.mkdirSync(PRINTS, { recursive: true }); await pg.screenshot({ path: path.join(PRINTS, `visualizar-${nome}.png`) }); await folha.locator(".pag").screenshot({ path: path.join(PRINTS, `folha-${nome}.png`) }); }
    await dlg.getByRole("button", { name: "Fechar" }).click();
    await dlg.waitFor({ state: "detached" });
  }
  await pg.click("#s-go");
  await pg.locator("#s-confirm [data-reducao]").getByText("Redução de 30,00% no IBS e na CBS").waitFor();
  if (PRINTS) await pg.locator("#s-confirm").screenshot({ path: path.join(PRINTS, "confirmar-reducao.png") });
  await pg.locator("#s-confirm").getByRole("button", { name: "Visualizar a nota" }).click();
  await pg.locator("dialog[data-visualizar]").waitFor();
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
  const e = await api("/api/empresa", { empresa: { ...EMPRESA, ie: "151234567", csosn: "102", municipio: "Belem", uf: "PA" } }); assert.ok(e.ok, e.erro);
  const dados = { dest: { doc: "11222333000181", nome: "CLIENTE & CIA", logradouro: "RUA A", numero: "1", bairro: "CENTRO", municipio: "Belem", uf: "PA", cMun: "1501402", cep: "66000000" },
    itens: [{ descricao: "CADERNO", ncm: "48202000", unidade: "UN", qtd: 3, vu: 10.5 }], pagamento: "17", frete: 9 };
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

test("Tela da NF-e: o botão abre a folha, também no quadro de confirmação", pular, async () => {
  const pg = await nav.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
  const erros = []; pg.on("pageerror", (e) => erros.push(e.message)); pg.on("dialog", (d) => d.accept());
  await pg.goto(`${URLBASE}/?t=${TOKEN}`);
  await pg.click('nav.menu button[data-p="p-nfe"]');
  await pg.click("#env-p");
  await pg.click("#n-ver");
  await pg.locator("#n-result .err").waitFor();
  for (const [id, v] of Object.entries({ "n-doc": "11222333000181", "n-nome": "CLIENTE DE TESTE LTDA", "n-log": "RUA A", "n-num": "1", "n-bairro": "CENTRO", "n-mun": "Belem", "n-uf": "PA", "n-cmun": "1501402" })) await pg.fill("#" + id, v);
  const inp = pg.locator("#n-items input");
  const rotulos = await inp.evaluateAll((xs) => xs.map((x) => x.closest("label")?.innerText || ""));
  for (const [re, v] of [[/Descri|Produto/i, "CADERNO"], [/NCM/i, "48202000"], [/Qtd|Quant/i, "3"], [/unit/i, "10,50"]]) {
    const k = rotulos.findIndex((r) => re.test(r)); assert.ok(k >= 0, `${re} em ${rotulos}`); await inp.nth(k).fill(v);
  }
  await pg.click("#n-ver");
  const dlg = pg.locator("dialog[data-visualizar]");
  await dlg.waitFor();
  await pg.frameLocator("dialog[data-visualizar] iframe").getByText("CLIENTE DE TESTE LTDA").waitFor();
  if (PRINTS) await pg.screenshot({ path: path.join(PRINTS, "visualizar-nfe-producao.png") });
  await dlg.getByRole("button", { name: "Fechar" }).click(); await dlg.waitFor({ state: "detached" });
  await pg.click("#n-go");
  await pg.locator("#n-confirm").getByRole("button", { name: "Visualizar a nota" }).click();
  await dlg.waitFor();
  assert.deepEqual(erros, []);
  await pg.close();
});
