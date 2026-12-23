// Base legal da reforma tributária (LC 214/2025) dentro do EmiteJá, sem internet.
// - fundamento(cClassTrib): redução e motivo, com o artigo da lei e a página do PDF.
// - possiveisPorNbs(nbs): tratamentos (cClassTrib) que o Anexo VIII v1.02 relaciona ao serviço (NBS fora dele: os que o
//   validador da Calculadora admite, marcados com fonteNbs "calculadora").
// - pdfGrifado(pedido): o PDF oficial da lei com o trecho que fundamenta grifado e sublinhado, abrindo na página.
// Os dados vêm de src/lc214-dados.json (gerado por scripts/gerar-lc214.mjs).
import { PDFDocument, PDFName, PDFNumber, PDFNull, rgb, StandardFonts } from "pdf-lib";
import DADOS from "./lc214-dados.json";
import PDF_LC214 from "../assets/lc214/lc214.pdf";
import { classTribDoNbs } from "./nbs-correlacao.js";

export const FONTE = DADOS.fonte;
const pct = (v) => `${String(v).replace(".", ",")}%`;
const TRIB = (c) => {
  const { pRedCBS: cbs, pRedIBSUF: uf, pRedIBSMun: mun } = c;
  if (!cbs && !uf && !mun) return "";
  if (cbs === uf && uf === mun) return cbs === 100 ? "alíquota zero no IBS e na CBS" : `redução de ${pct(cbs)} nas alíquotas do IBS e da CBS`;
  return `redução de ${pct(cbs)} na CBS e de ${pct(uf)} no IBS`;
};

/** Item do anexo da LC 214 que corresponde ao NBS (9 dígitos) para o cClassTrib, ex.: "II/2". */
export function itemDoAnexo(cClassTrib, nbs) {
  const n = String(nbs || "").replace(/\D/g, "");
  if (!n) return null;
  const ax = DADOS.classTrib[cClassTrib]?.anexo;
  if (!ax) return null;
  const achados = DADOS.itemNbs.filter((x) => x.anexo === ax && n.startsWith(x.prefixo)).sort((a, b) => b.prefixo.length - a.prefixo.length);
  return achados[0]?.item || null;
}

/**
 * Fundamento legal de um cClassTrib. opts.nbs liga também o item do anexo; opts.token entra na url do PDF.
 * Devolve null se o código não existe na tabela oficial.
 */
export function fundamento(cClassTrib, opts = {}) {
  const codigo = String(cClassTrib || "").replace(/\D/g, "").padStart(6, "0");
  const c = DADOS.classTrib[codigo];
  if (!c) return null;
  const item = itemDoAnexo(codigo, opts.nbs);
  const it = item && DADOS.anexos[item.split("/")[0]]?.itens[item.split("/")[1]];
  const reducao = TRIB(c);
  const base = c.fundamentoPendente ? `LC 214/2025 (artigo pendente de validação: ${c.fundamentoPendente})`
    : c.lc214 && c.lc214 !== "LC 214/2025" ? `LC 214/2025, ${c.lc214}` : "LC 214/2025";
  const q = new URLSearchParams({ c: codigo });
  if (item) q.set("nbs", String(opts.nbs).replace(/\D/g, ""));
  if (opts.token) q.set("t", opts.token);
  return {
    cClassTrib: codigo, cst: c.cst, cstDescricao: DADOS.cst[c.cst] || "", descricao: c.nome, nome: c.nome,
    pRedCBS: c.pRedCBS, pRedIBS: c.pRedIBSUF, pRedIBSUF: c.pRedIBSUF, pRedIBSMun: c.pRedIBSMun,
    temReducao: !!(c.pRedCBS || c.pRedIBSUF || c.pRedIBSMun),
    reducao, artigo: c.lc214 || "", lc214: base, fundamentoPendente: c.fundamentoPendente || "", trecho: c.trecho || "",
    anexo: c.anexo, itemAnexo: item, textoItemAnexo: it?.texto || "",
    motivo: `${reducao ? reducao[0].toUpperCase() + reducao.slice(1) : DADOS.cst[c.cst] || "Tratamento"} porque se trata de: ${c.nome}${item ? ` (Anexo ${item.replace("/", ", item ")})` : ""}. Base legal: ${base}.`,
    pagina: c.p || null, nfse: c.nfse, nfe: c.nfe,
    url: `/api/lc214/pdf?${q}${c.p || it ? `#page=${c.p || it.p}` : ""}`,
  };
}

/** cClassTrib que a tabela oficial admite na NFS-e para o NBS (e o serviço, se opts.cTribNac vier), com o fundamento de cada um (os com redução primeiro). */
export function possiveisPorNbs(nbs, opts = {}) {
  const n = String(nbs || "").replace(/\D/g, "");
  const corr = classTribDoNbs(n, opts.cTribNac);
  if (!corr) return null;
  return corr.lista.map((c) => fundamento(c, { ...opts, nbs: n })).filter(Boolean).map((f) => ({ ...f, fonteNbs: corr.fonte })).sort((a, b) => b.pRedCBS - a.pRedCBS);
}

/** Lista para a área de análise: todos os cClassTrib (filtro por texto, código, artigo ou NBS). */
export function pesquisar(termo = "", opts = {}) {
  const t = String(termo).trim().toLowerCase();
  const nbsDig = t.replace(/\D/g, "");
  if (nbsDig.length === 9 && classTribDoNbs(nbsDig)) return possiveisPorNbs(nbsDig, opts);
  return Object.keys(DADOS.classTrib).map((c) => fundamento(c, opts))
    .filter((f) => (!opts.soNfse || f.nfse) && (!t || [f.cClassTrib, f.descricao, f.artigo, f.cstDescricao, f.reducao, f.trecho].join(" ").toLowerCase().includes(t)))
    .sort((a, b) => (b.temReducao - a.temReducao) || a.cClassTrib.localeCompare(b.cClassTrib));
}

/** Trechos fixos (regime do Simples e calculadora de preço): rótulo e link do PDF grifado. */
export function trechos(opts = {}) {
  return Object.fromEntries(Object.entries(DADOS.trechos || {}).map(([k, t]) => [k, { rotulo: t.rotulo, trecho: t.trecho,
    url: `/api/lc214/pdf?trecho=${k}${opts.token ? `&t=${encodeURIComponent(opts.token)}` : ""}#page=${t.p}` }]));
}

export function artigo(n) { return DADOS.artigos[String(n).replace(/[^\dA-Z-]/gi, "").toUpperCase()] || null; }

// ---------- PDF grifado ----------
const cache = new Map();
const AMARELO = rgb(1, 0.9, 0.2), SUBLINHA = rgb(0.8, 0.1, 0.1), AZUL = rgb(0.106, 0.227, 0.525);
const semAcento = (s) => String(s).normalize("NFC").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7E -ÿ–—]/g, "");

/**
 * pedido: { c (cClassTrib), nbs, art, anexo, item, trecho }. Devolve { pdf: Uint8Array, pagina }.
 * Sem pedido, devolve a lei inteira sem grifo.
 */
export async function pdfGrifado(pedido = {}) {
  const chave = JSON.stringify([pedido.c || "", pedido.nbs || "", pedido.art || "", pedido.anexo || "", pedido.item || "", pedido.trecho || ""]);
  if (cache.has(chave)) return cache.get(chave);
  const marcas = [];
  let rotulo = "", destino = null;
  if (pedido.trecho && DADOS.trechos?.[pedido.trecho]) {
    const t = DADOS.trechos[pedido.trecho];
    marcas.push(...t.marcas); destino = { p: t.p, y: t.y }; rotulo = `EmiteJá · ${t.rotulo}`;
  } else if (pedido.c) {
    const f = fundamento(pedido.c, { nbs: pedido.nbs });
    const c = DADOS.classTrib[f?.cClassTrib];
    if (c?.marcas) { marcas.push(...c.marcas); destino = { p: c.p, y: c.y }; }
    if (f?.itemAnexo) {
      const [ax, n] = f.itemAnexo.split("/");
      const it = DADOS.anexos[ax]?.itens[n];
      if (it) { marcas.push({ p: it.p, r: [it.r], bloco: true }); if (!destino) destino = { p: it.p, y: it.y }; }
    }
    if (f) rotulo = `EmiteJá · cClassTrib ${f.cClassTrib}: ${f.reducao || f.cstDescricao}. ${f.lc214}${f.itemAnexo ? `; Anexo ${f.itemAnexo.replace("/", ", item ")}` : ""}.`;
  } else if (pedido.art) {
    const a = artigo(pedido.art);
    if (a) { marcas.push(...a.marcas); destino = { p: a.p, y: a.y }; rotulo = `EmiteJá · LC 214/2025, Art. ${pedido.art}`; }
  } else if (pedido.anexo) {
    const ax = DADOS.anexos[String(pedido.anexo).toUpperCase()];
    const it = ax && pedido.item ? ax.itens[pedido.item] : null;
    if (it) { marcas.push({ p: it.p, r: [it.r], bloco: true }); destino = { p: it.p, y: it.y }; }
    else if (ax) destino = { p: ax.p, y: ax.y };
    if (ax) rotulo = `EmiteJá · LC 214/2025, Anexo ${String(pedido.anexo).toUpperCase()}${it ? `, item ${pedido.item}` : ""}`;
  }
  const doc = await PDFDocument.load(PDF_LC214, { updateMetadata: false });
  const paginas = doc.getPages();
  for (const m of marcas) {
    const pg = paginas[m.p - 1];
    if (!pg) continue;
    for (const [x, y, w, h] of m.r) {
      pg.drawRectangle({ x, y, width: w, height: h, color: AMARELO, opacity: 0.38 });
      if (m.bloco) pg.drawRectangle({ x, y, width: w, height: h, borderColor: SUBLINHA, borderWidth: 0.9, opacity: 0, borderOpacity: 0.9 });
      else pg.drawLine({ start: { x, y: y + 0.6 }, end: { x: x + w, y: y + 0.6 }, thickness: 0.9, color: SUBLINHA });
    }
  }
  if (destino && rotulo) {
    const pg = paginas[destino.p - 1];
    const fonte = await doc.embedFont(StandardFonts.Helvetica);
    const txt = semAcento(rotulo).slice(0, 150);
    const tam = 7.5, larg = Math.min(fonte.widthOfTextAtSize(txt, tam) + 12, pg.getWidth() - 40);
    pg.drawRectangle({ x: 20, y: 14, width: larg, height: 15, color: rgb(1, 1, 1), borderColor: AZUL, borderWidth: 0.8 });
    pg.drawText(txt, { x: 26, y: 18.5, size: tam, font: fonte, color: AZUL, maxWidth: larg - 10 });
  }
  if (destino) {
    const pg = paginas[destino.p - 1];
    doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj([pg.ref, PDFName.of("XYZ"), PDFNull, PDFNumber.of(Math.min(pg.getHeight(), destino.y + 40)), PDFNull]));
  }
  const out = { pdf: await doc.save({ useObjectStreams: false }), pagina: destino?.p || 1 };
  if (cache.size > 30) cache.delete(cache.keys().next().value);
  cache.set(chave, out);
  return out;
}
