// Gera src/lc214-dados.json: tabela cClassTrib (com o fundamento na LC 214/2025) e a posição de cada trecho no PDF
// oficial da lei (assets/lc214/lc214.pdf), para o EmiteJá abrir o PDF já na página e com o trecho grifado.
//
// Fontes:
//  - PDF: Lei Complementar nº 214/2025, texto atualizado (Câmara dos Deputados, inclui a LC 227/2026), enviado pela Karla em 04/12/2026.
//  - Tabela: pacote @sinete/ibs-cbs-dados (Apache-2.0), extraído da Calculadora offline da RFB e do IT 2025.002 (CST e cClassTrib).
//
// Uso: node scripts/gerar-lc214.mjs   (rodar de novo quando trocar o PDF ou atualizar o pacote de dados)
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { getDocumentProxy } from "unpdf";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const PDF = path.join(raiz, "assets/lc214/lc214.pdf");
const require = createRequire(import.meta.url);
const pastaDados = path.join(path.dirname(require.resolve("@sinete/ibs-cbs-dados/package.json")), "src/data");
const ler = (n) => JSON.parse(fs.readFileSync(path.join(pastaDados, n), "utf8"));
const vigente = (x) => !x.vigencia || !x.vigencia.fim;

// ---------- 1. Linhas do PDF com posição ----------
const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(PDF)));
const linhas = [];
for (let p = 1; p <= pdf.numPages; p++) {
  const tc = await (await pdf.getPage(p)).getTextContent();
  let l = null;
  for (const i of tc.items) {
    if (i.hasEOL && !i.str) { l = null; continue; }
    const [fs_, , , , x, y] = i.transform;
    if (!l || Math.abs(l.y - y) > 2) { l = { p, y, x0: x, x1: x + i.width, fs: fs_, t: "" }; linhas.push(l); }
    l.t += i.str; l.x1 = Math.max(l.x1, x + i.width); l.x0 = Math.min(l.x0, x);
    if (i.hasEOL) l = null;
  }
}
for (const l of linhas) l.t = l.t.replace(/\s+/g, " ").trim();
const ret = (l) => [+(l.x0 - 1).toFixed(1), +(l.y - l.fs * 0.28).toFixed(1), +(l.x1 - l.x0 + 2).toFixed(1), +(l.fs * 1.22).toFixed(1)];
const marcas = (ls) => {
  const porPag = new Map();
  for (const l of ls) { if (!porPag.has(l.p)) porPag.set(l.p, []); porPag.get(l.p).push(ret(l)); }
  return [...porPag].map(([p, r]) => ({ p, r }));
};

// ---------- 2. Artigos ----------
const CAB = /^(LIVRO|TÍTULO|CAPÍTULO|Seção|Subseção|ANEXO)\b/;
const inicioArt = (n) => new RegExp(`^Art\\. ${n}(º|\\.)(\\s|$)`);
function artigo(n) {
  const i = linhas.findIndex((l) => inicioArt(n).test(l.t));
  if (i < 0) return null;
  let f = i + 1;
  while (f < linhas.length && !/^Art\. \d/.test(linhas[f].t) && !CAB.test(linhas[f].t)) f++;
  const ls = linhas.slice(i, f);
  // Divide em dispositivos: caput, incisos (I -), parágrafos (§ / Parágrafo único), alíneas (a)).
  const ROM = /^([IVXLC]+)\s?[-–]/, PAR = /^(§\s?(\d+)[º°o]?(-[A-Z])?|Parágrafo único)/, ALI = /^[a-z]\)/;
  const caput = { tipo: "caput", ls: [], filhos: [] };
  const raizes = [caput];
  let atual = caput, dono = caput, inc = null;
  for (const [k, l] of ls.entries()) {
    const novo = k > 0 && l.x0 > 90 && !/^\(/.test(l.t);
    let m;
    if (novo && (m = l.t.match(PAR))) { atual = { tipo: "par", id: m[2] ? m[2] + (m[3] || "") : "unico", ls: [l], filhos: [] }; raizes.push(atual); dono = atual; inc = null; }
    else if (novo && (m = l.t.match(ROM))) { atual = inc = { tipo: "inc", id: m[1], ls: [l], filhos: [] }; dono.filhos.push(atual); }
    else if (novo && ALI.test(l.t)) { atual = { tipo: "ali", ls: [l] }; (inc || dono).filhos.push(atual); }
    else atual.ls.push(l);
  }
  return { n, p: ls[0].p, y: ls[0].y, caput, pars: raizes.slice(1), ls };
}
const romano = (s) => { const v = { I: 1, V: 5, X: 10, L: 50, C: 100 }; let t = 0; for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; t += a < b ? -a : a; } return t; };
const tudo = (d) => [...d.ls, ...(d.filhos || []).flatMap(tudo)];

/** Trechos grifados a partir da referência da tabela (ex.: "Art. 127, I a XVIII", "Art. 212, § 3º, I", "Art. 158, parágrafo único"). */
function grifos(ref) {
  const m = String(ref || "").match(/^Art\.\s*(\d+)(?:º)?(?:-([A-Z]))?\s*,?\s*(.*)$/);
  if (!m) return null;
  const a = artigo(m[1] + (m[2] ? "-" + m[2] : ""));
  if (!a) return null;
  const sel = new Set(a.caput.ls);
  let ctx = a.caput, parSemInc = null;
  const resto = m[3].replace(/\(.*?\)/g, "").replace(/\bcaput\b/g, "").trim();
  const toks = resto ? resto.split(/\s*,\s*|\s+e\s+/).filter(Boolean) : [];
  for (const tk of toks) {
    let r;
    if ((r = tk.match(/^§\s*(\d+)º?(-[A-Z])?/)) || /^parágrafo único/i.test(tk)) {
      const id = r ? r[1] + (r[2] || "") : "unico";
      const p = a.pars.find((x) => x.id === id);
      if (p) { p.ls.forEach((l) => sel.add(l)); ctx = p; parSemInc = p; }
    } else if ((r = tk.match(/^([IVXLC]+)\s+a\s+([IVXLC]+)$/))) {
      const [de, ate] = [romano(r[1]), romano(r[2])];
      for (const inc of ctx.filhos.filter((f) => f.tipo === "inc" && romano(f.id) >= de && romano(f.id) <= ate)) tudo(inc).forEach((l) => sel.add(l));
      parSemInc = null;
    } else if ((r = tk.match(/^([IVXLC]+)$/))) {
      const inc = ctx.filhos.find((f) => f.tipo === "inc" && f.id === r[1]);
      if (inc) tudo(inc).forEach((l) => sel.add(l));
      parSemInc = null;
    }
  }
  if (parSemInc) tudo(parSemInc).forEach((l) => sel.add(l));
  const ls = a.ls.filter((l) => sel.has(l));
  return { artigo: Number(m[1]), p: a.p, y: a.y, marcas: marcas(ls), trecho: ls.map((l) => l.t).join(" ").replace(/\s*\([^()]*Lei Complementar nº[^()]*\)/g, "").slice(0, 1500) };
}

// ---------- 3. Anexos (primeira ocorrência de cada ANEXO; a segunda série é a do Simples Nacional) ----------
const anexos = {};
{
  const ini = [];
  for (const [i, l] of linhas.entries()) {
    const m = l.t.match(/^ANEXO ([IVXL]+)$/);
    if (m && !ini.find((x) => x.nome === m[1])) ini.push({ nome: m[1], i });
    if (m && m[1] === "XIX") break;
  }
  for (const [k, a] of ini.entries()) {
    const fim = k + 1 < ini.length ? ini[k + 1].i : linhas.length;
    const ls = linhas.slice(a.i, fim);
    const titulo = ls.slice(1, 4).map((l) => l.t).join(" ").replace(/\s*ITEM\b.*$/, "");
    anexos[a.nome] = { p: ls[0].p, y: ls[0].y, titulo, itens: {} };
    // Linhas que começam com o número do item, na coluna da esquerda.
    const nums = ls.map((l, j) => ({ l, j, m: l.t.match(/^(\d{1,3})(\s|$)/) })).filter((x) => x.m && x.l.x0 < 130);
    const cab = ls.find((l) => /^ITEM\b/.test(l.t));
    for (const [q, x] of nums.entries()) {
      const prox = nums[q + 1];
      const mesmaPag = (o) => o && o.l.p === x.l.p;
      const ant = nums[q - 1];
      const topo = mesmaPag(ant) ? (ant.l.y + x.l.y) / 2 : (cab && cab.p === x.l.p ? cab.y - 4 : x.l.y + x.l.fs * 2);
      const base = mesmaPag(prox) ? (x.l.y + prox.l.y) / 2 : x.l.y - x.l.fs * 2;
      const daLinha = ls.filter((l) => l.p === x.l.p && l.y <= topo && l.y > base);
      if (!daLinha.length) continue;
      const x0 = Math.min(...daLinha.map((l) => l.x0)), x1 = Math.max(...daLinha.map((l) => l.x1));
      const r = [+(x0 - 2).toFixed(1), +(base + x.l.fs * 0.3).toFixed(1), +(x1 - x0 + 4).toFixed(1), +(topo - base).toFixed(1)];
      if (anexos[a.nome].itens[x.m[1]]) continue;
      anexos[a.nome].itens[x.m[1]] = { p: x.l.p, y: topo, r, texto: daLinha.sort((u, v) => v.y - u.y).map((l) => l.t).join(" ").slice(0, 400) };
    }
  }
}

// ---------- 4. Tabela cClassTrib ----------
const ANEXO_NUM = { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII", 8: "VIII", 9: "IX", 10: "X", 11: "XI", 12: "XII", 13: "XIII", 14: "XIV", 15: "XV" };
const cst = Object.fromEntries(ler("cst.json").filter((c) => vigente(c) && c.familia === "CBS_IBS").map((c) => [c.codigo, c.descricao]));
const classTrib = {};
const semPosicao = [];
for (const c of ler("classTrib.json")) {
  if (!vigente(c) || c.familia !== "CBS_IBS") continue;
  const red = {};
  for (const r of c.reducoes.filter(vigente)) red[r.tributo] = Number(r.pRed);
  const ref = c.legal?.lc214 || c.legal?.fundamento?.[0]?.resumo || "";
  const g = ref ? grifos(ref) : null;
  if (ref && !g) semPosicao.push(`${c.codigo} ${ref}`);
  const anexo = ANEXO_NUM[Number(c.anexo)] || null;
  classTrib[c.codigo] = {
    cst: c.cst, nome: c.nome, descricao: c.descricao,
    pRedCBS: red.CBS ?? 0, pRedIBSUF: red.IBSUF ?? 0, pRedIBSMun: red.IBSMun ?? 0,
    lc214: ref, anexo: anexo && anexos[anexo] ? anexo : null,
    nfse: c.dfe.some((d) => d.modelo === 91 && vigente(d)), nfe: c.dfe.some((d) => d.modelo === 55 && vigente(d)),
    ...(g ? { artigo: g.artigo, p: g.p, y: g.y, marcas: g.marcas, trecho: g.trecho } : {}),
  };
}

// ---------- 5. NBS → cClassTrib possíveis na NFS-e (e item do anexo, quando houver) ----------
const nbs = {};
for (const x of ler("nfseNbs.json").filter(vigente)) {
  if (!classTrib[x.cClassTrib]) continue;
  (nbs[x.nbs] ||= new Set()).add(x.cClassTrib);
}
// Item do anexo pelo NBS: lido do próprio texto da lei (coluna NBS de cada item dos anexos).
const itemNbs = [];
for (const [ax, a] of Object.entries(anexos)) for (const [n, it] of Object.entries(a.itens)) {
  for (const m of it.texto.matchAll(/\b(\d)\.(\d{4})(?:\.(\d{1,2}))?(?:\.(\d{2}))?\b/g)) itemNbs.push({ prefixo: m.slice(1).filter(Boolean).join(""), anexo: ax, item: `${ax}/${n}` });
}

// Início (e caput) de cada artigo, para abrir a lei em qualquer artigo.
const artigos = {};
for (const l of linhas) {
  const m = l.t.match(/^Art\. (\d+(?:-[A-Z])?)(º|\.)(\s|$)/);
  if (!m || artigos[m[1]]) continue;
  const a = artigo(m[1]);
  if (a) artigos[m[1]] = { p: a.p, y: a.y, marcas: marcas(a.caput.ls) };
}

// Trechos citados pela calculadora de preço e pelo regime do Simples (abrem o PDF já grifados: /api/lc214/pdf?trecho=).
// "ref" usa a mesma leitura de dispositivos da tabela; "de"/"ate" procuram o texto (para a LC 123 alterada pela LC 214).
function porTexto(de, ate) {
  const i = linhas.findIndex((l) => l.t.startsWith(de));
  if (i < 0) return null;
  let f = i;
  while (f < linhas.length - 1 && !linhas[f].t.includes(ate)) f++;
  const ls = linhas.slice(i, f + 1);
  return { p: ls[0].p, y: ls[0].y, marcas: marcas(ls), trecho: ls.map((l) => l.t).join(" ").slice(0, 1500) };
}
const TRECHOS = {
  "regime-regular": { rotulo: "LC 214/2025, art. 41, § 3º (Simples pode optar pelo regime regular do IBS/CBS)", ref: "Art. 41, § 3º" },
  "credito-simples": { rotulo: "LC 214/2025, art. 47, § 3º (crédito na compra de optante do Simples)", ref: "Art. 47, § 3º" },
  "base-fora": { rotulo: "LC 214/2025, art. 12, § 2º (ICMS, ISS e PIS/COFINS fora da base do IBS/CBS até 2032)", ref: "Art. 12, § 2º, I e V" },
  "ibs-2027": { rotulo: "LC 214/2025, art. 344 (IBS de 0,1% em 2027 e 2028)", ref: "Art. 344" },
  "cbs-2027": { rotulo: "LC 214/2025, art. 347 (CBS de 2027 e 2028: referência menos 0,1 ponto)", ref: "Art. 347" },
  // Cancelamento de nota (aviso do botão "Cancelar"): multas da LC 227/2026 incluídas na LC 214.
  "multa-involuntaria": { rotulo: "LC 214/2025, art. 341-A (infração vale mesmo sem intenção)", de: "Art. 341-A. Constitui infração", ate: "obrigação tributária principal ou acessória." },
  "multa-cancelamento": { rotulo: "LC 214/2025, art. 341-G, XVII (multa por cancelar documento fiscal: 66% e 33%)", de: "XVII - cancelar documento fiscal", ate: "(trinta e três por cento) do valor do tributo de referência" },
  "multa-reincidencia": { rotulo: "LC 214/2025, art. 341-G, §§ 1º e 2º (multa 50% maior se repetir em 3 anos)", de: "§ 1º As penalidades de que trata este artigo serão majoradas", ate: "efetuado o lançamento anterior." },
  "tributo-referencia": { rotulo: "LC 214/2025, art. 341-G, § 5º (tributo de referência: 6% + 12% do valor em 2026)", de: "§ 5º Para fins do disposto nos incisos XI, XII", ate: "b) para o IBS, a 12%" },
  "multa-2026-60dias": { rotulo: "LC 214/2025, art. 348, §§ 3º e 4º (em 2026, 60 dias para regularizar após a intimação)", de: "§ 3º Durante o período a que se refere o caput deste artigo, caso seja lavrado", ate: "imposta ao sujeito passivo." },
  "multa-reducoes": { rotulo: "LC 214/2025, art. 341-H (desconto de 50% a 20% na multa paga ou parcelada)", de: "Art. 341-H. As multas de que tratam", ate: "antes da sua inscrição em dívida" },
  "opcao-semestral": { rotulo: "LC 123/2006, art. 13, §§ 9º e 10 (opção semestral pelo regime regular, em setembro e março)", de: "§ 9º É facultado ao optante pelo Simples Nacional apurar", ate: "a cada semestre, na forma regulamentada pelo CGSN" },
};
const trechos = {};
for (const [k, t] of Object.entries(TRECHOS)) {
  const g = t.ref ? grifos(t.ref) : porTexto(t.de, t.ate);
  if (!g) { semPosicao.push(`trecho ${k}`); continue; }
  trechos[k] = { rotulo: t.rotulo, p: g.p, y: g.y, marcas: g.marcas, trecho: g.trecho };
}

const dados = {
  geradoEm: new Date().toISOString().slice(0, 10),
  fonte: {
    pdf: "Lei Complementar nº 214, de 16 de janeiro de 2025, texto atualizado (Câmara dos Deputados, com as alterações da LC 227/2026)",
    tabela: "Tabela cClassTrib do IT 2025.002 v1.60 e Calculadora offline da RFB V0059, via @sinete/ibs-cbs-dados " + JSON.parse(fs.readFileSync(path.join(pastaDados, "../../package.json"), "utf8")).version,
  },
  paginas: pdf.numPages, cst, classTrib,
  anexos: Object.fromEntries(Object.entries(anexos).filter(([, v]) => Object.keys(v.itens).length && !/Simples Nacional|Lei Complementar nº 123/.test(v.titulo))),
  artigos, trechos,
  nbs: Object.fromEntries(Object.entries(nbs).map(([k, v]) => [k, [...v].sort()])),
  itemNbs,
};
fs.writeFileSync(path.join(raiz, "src/lc214-dados.json"), JSON.stringify(dados));
console.log(`cClassTrib: ${Object.keys(classTrib).length} (${Object.values(classTrib).filter((c) => c.marcas).length} com trecho no PDF); anexos: ${Object.keys(anexos).join(", ")}; NBS: ${Object.keys(nbs).length}`);
if (semPosicao.length) console.log("Sem posição no PDF:\n  " + semPosicao.join("\n  "));
