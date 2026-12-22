// DANFSe no leiaute oficial "DANFSe v2.0" (NT SE/CGNFS-e 008/2026, versão 1.0, de 05/05/2026), montado só com os
// dados do XML autorizado da NFS-e. Desde 03/08/2026 o governo não gera mais o PDF: cabe ao sistema emissor gerar.
// Medidas em cm conforme a tabela do item 2.4.5 e o Anexo I da NT. Nenhum campo é preenchido sem a tag correspondente
// (item 2.1); campo sem informação no XML sai com um traço (nota 12).
import qrcode from "qrcode-generator";
import LOGO from "../assets/nfse-logo.png";
import MUNICIPIOS from "../assets/municipios-ibge.csv";

// ---------- leitura do XML ----------
export const desfazXml = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
/** Conteúdo bruto (com subtags) do primeiro <nome> dentro de xml; "" se não houver. */
const grupo = (xml, nome) => {
  const m = String(xml || "").match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : "";
};
/** Texto do primeiro <nome> dentro de xml, sem espaços nas pontas; "" se não houver. */
const tag = (xml, nome) => desfazXml(grupo(xml, nome)).trim();
const tira = (xml, nome) => String(xml || "").replace(new RegExp(`<(?:\\w+:)?${nome}[\\s>][\\s\\S]*?</(?:\\w+:)?${nome}>`, "g"), "");

// ---------- tabelas de domínio (leiaute da NFS-e / NT 008) ----------
const UF_IBGE = { 11: "RO", 12: "AC", 13: "AM", 14: "RR", 15: "PA", 16: "AP", 17: "TO", 21: "MA", 22: "PI", 23: "CE", 24: "RN", 25: "PB", 26: "PE", 27: "AL", 28: "SE", 29: "BA", 31: "MG", 32: "ES", 33: "RJ", 35: "SP", 41: "PR", 42: "SC", 43: "RS", 50: "MS", 51: "MT", 52: "GO", 53: "DF" };
let MUN = null;
export const municipio = (cod) => {
  if (!MUN) { MUN = new Map(); for (const l of MUNICIPIOS.split(/\r?\n/)) { const [c, n, uf] = l.split(";"); if (c) MUN.set(c, [n, uf]); } }
  return MUN.get(String(cod || "")) || null;
};
const ufDe = (cod) => UF_IBGE[String(cod || "").slice(0, 2)] || "";
const TP_EMIT = { 1: "Prestador", 2: "Tomador", 3: "Intermediário" };
const C_STAT = { 100: "NFS-e Gerada", 101: "NFS-e de Substituição Gerada", 102: "NFS-e de Decisão Judicial ou Administrativa", 103: "NFS-e Avulsa", 107: "NFS-e MEI" };
const FIN_NFSE = { 0: "NFS-e regular", 1: "NFS-e de crédito", 2: "NFS-e de débito" };
const SIMPLES = { 1: "Não Optante", 2: "Optante - Microempreendedor Individual (MEI)", 3: "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)" };
const REGAP = { 1: "Regime de apuração dos tributos federais e municipal pelo Simples Nacional", 2: "Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme respectiva legislação municipal do tributo", 3: "Regime de apuração dos tributos federais e municipal pela NFS-e conforme respectivas legislações federal e municipal de cada tributo" };
const REG_ESP = { 0: "Nenhum", 1: "Ato Cooperado (Cooperativa)", 2: "Estimativa", 3: "Microempresa Municipal", 4: "Notário ou Registrador", 5: "Profissional Autônomo", 6: "Sociedade de Profissionais", 9: "Outros" };
const TRIB_ISSQN = { 1: "Operação Tributável", 2: "Imunidade", 3: "Exportação de serviço", 4: "Não Incidência" };
const TP_IMUNIDADE = { 0: "Imunidade (tipo não informado na nota de origem)", 1: "Patrimônio, renda ou serviços, uns dos outros (CF88, Art 150, VI, a)", 2: "Templos de qualquer culto (CF88, Art 150, VI, b)", 3: "Patrimônio, renda ou serviços dos partidos políticos, inclusive suas fundações, das entidades sindicais dos trabalhadores, das instituições de educação e de assistência social, sem fins lucrativos, atendidos os requisitos da lei (CF88, Art 150, VI, c)", 4: "Livros, jornais, periódicos e o papel destinado a sua impressão (CF88, Art 150, VI, d)", 5: "Fonogramas e videofonogramas musicais produzidos no Brasil contendo obras musicais ou literomusicais de autores brasileiros e/ou obras em geral interpretadas por artistas brasileiros bem como os suportes materiais ou arquivos digitais que os contenham (CF88, Art 150, VI, e)" };
const TP_SUSP = { 1: "Exigibilidade Suspensa por Decisão Judicial", 2: "Exigibilidade Suspensa por Processo Administrativo" };
const TP_BM = { 1: "Isenção", 2: "Redução da Base de Cálculo", 3: "Redução da Base de Cálculo", 4: "Alíquota Diferenciada" };
const TP_RET_ISSQN = { 1: "Não Retido", 2: "Retido pelo Tomador", 3: "Retido pelo Intermediário" };
const TP_RET_PISCOFINS = { 0: "PIS/COFINS/CSLL Não Retidos", 1: "PIS/COFINS Retido", 2: "PIS/COFINS Não Retido", 3: "PIS/COFINS/CSLL Retidos", 4: "PIS/COFINS Retidos, CSLL Não Retido", 5: "PIS Retido, COFINS/CSLL Não Retido", 6: "COFINS Retido, PIS/CSLL Não Retido", 7: "PIS Não Retido, COFINS/CSLL Retidos", 8: "PIS/COFINS Não Retidos, CSLL Retido", 9: "COFINS Não Retido, PIS/CSLL Retidos" };
const desc = (tab, cod) => (cod === "" ? "" : tab[cod] ?? cod);
const comCod = (tab, cod) => (cod === "" ? "" : tab[cod] ? `${cod} - ${tab[cod]}` : cod);

export const TXT = {
  semValidade: "NFS-e SEM VALIDADE JURÍDICA",
  previa: "PRÉVIA: NOTA AINDA NÃO ENVIADA, SEM VALIDADE JURÍDICA",
  previaChave: "Gerada pelo Emissor Nacional na autorização",
  previaQr: "Prévia para conferência. O código QR e a chave de acesso só existem depois da autorização.",
  qr: "A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e",
  tomaNao: "TOMADOR/ADQUIRENTE DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e",
  destNao: "DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e",
  destToma: "O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO",
  intermNao: "INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e",
  semIssqn: "TRIBUTAÇÃO MUNICIPAL (ISSQN) - OPERAÇÃO NÃO SUJEITA AO ISSQN",
};
export const URL_CONSULTA = "https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=";

// ---------- formatação (máscaras da tabela 2.4.5) ----------
const TRACO = "-";
const reticencias = (s, max) => (s.length > max ? s.slice(0, max) + "..." : s);
const n2 = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl = (v) => (v === "" || v == null || isNaN(Number(v)) ? TRACO : "R$ " + n2(v));
const pct = (v) => (v === "" || v == null || isNaN(Number(v)) ? TRACO : n2(v) + " %");
/** Código IBGE do município com a máscara do DANFSe oficial (99.99999). */
const ibge = (c) => (/^\d{7}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2)}` : c);
const fmtDoc = (d) => !d ? "" : d.length === 14 ? d.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d;
const fmtDh = (iso) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : iso);
const fmtD = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : iso);
const fone = (f) => (!f ? "" : /^\d{10,11}$/.test(f) ? `(${f.slice(0, 2)}) ${f.slice(2, -4)}-${f.slice(-4)}` : f);
const cep = (c) => (/^\d{8}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 5)}-${c.slice(5)}` : c);
const ctn = (c) => (/^\d{6}$/.test(c) ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4)}` : c);
const nbs = (c) => (/^\d{9}$/.test(c) ? `${c[0]}.${c.slice(1, 5)}.${c.slice(5, 7)}.${c.slice(7)}` : c);
const junta = (partes, sep = " / ") => (partes.some((p) => p !== "" && p !== TRACO) ? partes.map((p) => (p === "" ? TRACO : p)).join(sep) : "");
const soma = (vals) => { const ok = vals.filter((v) => v !== "" && !isNaN(Number(v))); return ok.length ? ok.reduce((a, v) => a + Number(v), 0).toFixed(2) : ""; };

/** Pessoa (prestador/tomador/destinatário/intermediário) com os campos da tabela 2.4.5. */
function pessoa(g, extra = {}) {
  const end = grupo(g, "end") || extra.end || "";
  const nac = grupo(end, "endNac") || extra.endNac || "", ext = grupo(end, "endExt");
  const cMun = tag(nac, "cMun");
  const mun = municipio(cMun);
  const nome = mun ? mun[0] : extra.nomeMun || "";
  const uf = mun ? mun[1] : tag(nac, "UF") || ufDe(cMun);
  return {
    doc: fmtDoc(tag(g, "CNPJ") || tag(g, "CPF")) || tag(g, "NIF") || fmtDoc(extra.doc || ""),
    im: tag(g, "IM") || extra.im || "",
    fone: fone(tag(g, "fone") || (extra.fone ?? "")),
    nome: reticencias(tag(g, "xNome") || extra.nome || "", 77),
    municipio: ext ? tag(ext, "xCidade") : junta([nome, uf]),
    ibgeCep: ext ? junta([tag(ext, "cPais"), tag(ext, "cEndPost")]) : junta([ibge(cMun), cep(tag(nac, "CEP"))]),
    endereco: reticencias([tag(end, "xLgr"), tag(end, "nro"), tag(end, "xCpl"), tag(end, "xBairro")].filter(Boolean).join(", "), 77),
    email: tag(g, "email") || (extra.email ?? ""),
  };
}

/**
 * Lê o XML da NFS-e e devolve, campo a campo, o que vai no DANFSe e de quais tags veio.
 * Também usado pela conferência automática (scripts/conferir-danfse.mjs).
 */
export function danfseDados(nfseXml, { cancelada = false, substituida = false } = {}) {
  const xml = String(nfseXml);
  const inf = grupo(xml, "infNFSe") || xml;
  const dps = grupo(inf, "infDPS");
  const nf = tira(inf, "DPS"); // só as tags da NFS-e (fora da DPS)
  const nfIbs = grupo(nf, "IBSCBS"), nfVal = grupo(tira(nf, "IBSCBS"), "valores");
  const ibsVal = grupo(nfIbs, "valores"), tot = grupo(nfIbs, "totCIBS");
  const dpsIbs = grupo(dps, "IBSCBS"), dpsVal = grupo(tira(dps, "IBSCBS"), "valores");
  const prest = grupo(dps, "prest"), reg = grupo(prest, "regTrib"), emit = grupo(nf, "emit"), endE = grupo(emit, "enderNac");
  const toma = grupo(dps, "toma"), interm = grupo(dps, "interm"), dest = grupo(dpsIbs, "dest");
  const serv = grupo(dps, "serv"), cServ = grupo(serv, "cServ"), locPrest = grupo(serv, "locPrest"), infoCompl = grupo(serv, "infoCompl");
  const trib = grupo(dpsVal, "trib"), tribMun = grupo(trib, "tribMun"), tribFed = grupo(trib, "tribFed"), piscofins = grupo(tribFed, "piscofins");
  const descCI = grupo(dpsVal, "vDescCondIncond"), totTrib = grupo(trib, "totTrib");
  const chave = (xml.match(/Id="NFS([0-9A-Z]{50})"/) || [])[1] || "";
  const tpAmb = tag(dps, "tpAmb"), cTribNac = tag(cServ, "cTribNac");
  const dCompet = tag(dps, "dCompet");

  // Telefone e e-mail do prestador: só os informados na DPS (grupo prest), como no DANFSe oficial do ADN.
  // O emit (dados do Cadastro Nacional) não completa esses dois campos; sem a tag, sai traço.
  const P = pessoa(prest, { doc: tag(emit, "CNPJ") || tag(emit, "CPF"), im: tag(emit, "IM"), nome: tag(emit, "xNome"), end: endE, endNac: endE, nomeMun: tag(nf, "xLocEmi") });
  // Município do cabeçalho: xLocEmi + UF do emitente; não exibir se o item do cód. de tributação nacional for 99.
  const ufEmit = tag(endE, "UF") || ufDe(tag(dps, "cLocEmi"));
  const munCab = cTribNac.startsWith("99") ? "" : `Município: ${junta([tag(nf, "xLocEmi"), ufEmit], " - ")}`;

  const indDest = tag(dps, "indDest") || tag(dpsIbs, "indDest");
  const vISSQN = tag(nfVal, "vISSQN");
  const vDescIncond = tag(descCI, "vDescIncond"), vDescCond = tag(descCI, "vDescCond");
  const vIBSTot = tag(grupo(tot, "gIBS"), "vIBSTot"), vCBS = tag(grupo(tot, "gCBS"), "vCBS");
  const uf = grupo(ibsVal, "uf"), mun = grupo(ibsVal, "mun"), fed = grupo(ibsVal, "fed");
  const gIBSCBS = grupo(grupo(dpsIbs, "valores"), "trib");

  // Informações complementares: ordem e rótulos da tabela 2.4.5, separadas por pipes, mais a linha fixa da nota 10.
  const seg = [];
  const add = (rot, val) => { if (val) seg.push(`${rot} ${val}`); };
  add("Inf. Cont.:", tag(infoCompl, "xInfComp"));
  add("NFS-e Subst.:", tag(grupo(dps, "subst"), "chSubstda"));
  add("Doc. Ref.:", tag(infoCompl, "docRef"));
  add("Cod. Obra:", tag(grupo(serv, "obra"), "cObra"));
  add("Insc. Imob.:", tag(grupo(serv, "obra"), "inscImobFisc") || tag(grupo(dpsIbs, "imovel"), "inscImobFisc"));
  add("Cod. Evt.:", tag(grupo(serv, "atvEvento"), "idAtvEvt"));
  add("Doc. Tec.:", tag(infoCompl, "idDocTec"));
  add("Núm. Ped.:", tag(infoCompl, "xPed"));
  add("Item Ped.:", [...String(grupo(infoCompl, "gItemPed")).matchAll(/<(?:\w+:)?xItemPed>([\s\S]*?)<\//g)].map((m) => desfazXml(m[1]).trim()).filter(Boolean).join("; "));
  add("Inf. A. T. Mun.:", tag(nf, "xOutInf"));
  const vT = grupo(totTrib, "vTotTrib"), pT = grupo(totTrib, "pTotTrib");
  const aprox = (v, p) => (v !== "" ? brl(v) : p !== "" ? pct(p) : TRACO);
  let totais = `Totais aproximados dos Tributos cfe. Lei n° 12.741/2012: Federais: ${aprox(tag(vT, "vTotTribFed"), tag(pT, "pTotTribFed"))}; Estaduais: ${aprox(tag(vT, "vTotTribEst"), tag(pT, "pTotTribEst"))}; Municipais: ${aprox(tag(vT, "vTotTribMun"), tag(pT, "pTotTribMun"))};`;
  // pTotTribSN está no XML autorizado; o DANFSe do ADN não o imprime, mas o dado é da nota e fica visível aqui.
  if (tag(totTrib, "pTotTribSN") !== "") totais += ` Simples Nacional: ${pct(tag(totTrib, "pTotTribSN"))};`;
  const outras = reticencias(seg.join(" | "), 1997);

  return {
    tpAmb, chave, cancelada, substituida,
    qr: URL_CONSULTA + chave,
    cab: { municipio: munCab, ambGer: tag(nf, "ambGer"), tpAmb },
    nfse: {
      numero: tag(nf, "nNFSe"), competencia: fmtD(dCompet), dhNfse: fmtDh(tag(nf, "dhProc")),
      nDps: tag(dps, "nDPS"), serie: tag(dps, "serie"), dhDps: fmtDh(tag(dps, "dhEmi")),
      emitente: desc(TP_EMIT, tag(dps, "tpEmit")),
      situacao: reticencias(desc(C_STAT, tag(nf, "cStat")), 37),
      finalidade: reticencias(desc(FIN_NFSE, tag(dps, "finNFSe") || tag(dpsIbs, "finNFSe")), 37),
    },
    prest: { ...P, simples: reticencias(desc(SIMPLES, tag(reg, "opSimpNac")), 37), regime: reticencias(desc(REGAP, tag(reg, "regApTribSN")), 77) },
    toma: toma ? pessoa(toma) : null,
    dest: dest ? pessoa(dest) : null,
    destEhToma: !dest && !!toma && indDest !== "1",
    interm: interm ? pessoa(interm) : null,
    serv: {
      codTrib: junta([ctn(cTribNac), tag(cServ, "cTribMun")]), // sem cTribMun: "17.19.01 / -", como o oficial
      nbs: nbs(tag(cServ, "cNBS")),
      local: junta([tag(nf, "xLocPrestacao"), ufDe(tag(locPrest, "cLocPrestacao")), tag(locPrest, "cPaisPrestacao")]),
      descTrib: reticencias(tag(nf, "xTribMun") || tag(nf, "xTribNac"), 167),
      descricao: reticencias(tag(cServ, "xDescServ"), 1297),
    },
    issqn: tribMun ? {
      tipo: desc(TRIB_ISSQN, tag(tribMun, "tribISSQN")),
      incid: junta([tag(nf, "xLocIncid"), ufDe(tag(nf, "cLocIncid")), tag(tribMun, "cPaisResult")]),
      regEsp: desc(REG_ESP, tag(reg, "regEspTrib")), regEspCod: tag(reg, "regEspTrib"),
      imunidade: reticencias(desc(TP_IMUNIDADE, tag(tribMun, "tpImunidade")), 37),
      suspensao: reticencias(desc(TP_SUSP, tag(grupo(tribMun, "exigSusp"), "tpSusp")), 37),
      processo: tag(grupo(tribMun, "exigSusp"), "nProcesso"),
      bm: reticencias(desc(TP_BM, tag(nfVal, "tpBM")), 37),
      calcBm: tag(nfVal, "vCalcBM") || tag(grupo(tribMun, "BM"), "vRedBCBM"),
      dedRed: soma([tag(grupo(dpsVal, "vDedRed"), "vDR") || tag(nfVal, "vCalcDR"), tag(ibsVal, "vCalcReeRepRes")]),
      descIncond: vDescIncond,
      bc: tag(nfVal, "vBC"), aliq: tag(nfVal, "pAliqAplic"),
      retencao: desc(TP_RET_ISSQN, tag(tribMun, "tpRetISSQN")),
      apurado: vISSQN,
    } : null,
    fed: {
      irrf: tag(tribFed, "vRetIRRF"), cp: tag(tribFed, "vRetCP"), csll: tag(tribFed, "vRetCSLL"),
      pis: tag(piscofins, "vPis"), cofins: tag(piscofins, "vCofins"),
      descRet: comCod(TP_RET_PISCOFINS, tag(piscofins, "tpRetPisCofins")), // "0 - PIS/COFINS/CSLL Não Retidos", como o oficial
      linhaPis: !dCompet || dCompet <= "2026-12-31", // nota 6
    },
    ibs: {
      cst: junta([tag(gIBSCBS, "CST"), tag(gIBSCBS, "cClassTrib")]),
      indicador: junta([tag(dpsIbs, "cIndOp"), tag(nfIbs, "cLocalidadeIncid"), tag(nfIbs, "xLocalidadeIncid"), ufDe(tag(nfIbs, "cLocalidadeIncid"))]),
      exclusoes: soma([vDescIncond, tag(ibsVal, "vCalcReeRepRes"), vISSQN, tag(piscofins, "vPis"), tag(piscofins, "vCofins")]),
      bc: tag(ibsVal, "vBC"),
      redAliq: junta([tag(uf, "pRedAliqUF"), tag(mun, "pRedAliqMun"), tag(fed, "pRedAliqCBS")].map((x) => (x === "" ? "" : pct(x)))),
      aliqIbs: junta([tag(uf, "pIBSUF"), tag(mun, "pIBSMun")].map((x) => (x === "" ? "" : pct(x)))),
      efetMun: tag(mun, "pAliqEfetMun"), vMun: tag(grupo(tot, "gIBSMunTot"), "vIBSMun"),
      efetUf: tag(uf, "pAliqEfetUF"), vUf: tag(grupo(tot, "gIBSUFTot"), "vIBSUF"),
      vIbs: vIBSTot, pCbs: tag(fed, "pCBS"), efetCbs: tag(fed, "pAliqEfetCBS"), vCbs: vCBS,
    },
    tot: {
      vServ: tag(grupo(dpsVal, "vServPrest"), "vServ"), descIncond: vDescIncond, descCond: vDescCond,
      ret: tag(nfVal, "vTotalRet"), liq: tag(nfVal, "vLiq"),
      ibsCbs: soma([vIBSTot, vCBS]), liqIbsCbs: tag(tot, "vTotNF"),
    },
    info: { outras, totais },
    canhoto: `${tag(nf, "nNFSe") || TRACO} / ${chave || TRACO}`,
  };
}

// ---------- desenho (HTML para imprimir / salvar em PDF) ----------
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const val = (s) => esc(s === "" || s == null ? TRACO : s);

function qrSvg(texto) {
  const q = qrcode(0, "M"); q.addData(texto); q.make();
  return q.createSvgTag({ cellSize: 1, margin: 0, scalable: true });
}

// opts.previa: folha montada antes do envio (nfse-visualizar.js): sem QR Code nem chave e com a marca "PRÉVIA".
export function danfseHtml(nfseXml, opts = {}) {
  const d = danfseDados(nfseXml, opts), previa = !!opts.previa;
  if (previa) { d.nfse.situacao = "Prévia, ainda não enviada"; d.ibs.exclusoes = ""; }
  // c(rótulo, valor, colunas, classes extras). Rótulo 6 pt (7 pt e caixa alta no bloco de identificação).
  const c = (rot, v, span = 1, cls = "") => `<div class="c s${span} ${cls}"><b>${esc(rot)}</b><span>${val(v)}</span></div>`;
  const t = (titulo) => `<div class="c s1 tit"><b>${esc(titulo)}</b></div>`;
  const linha = (cls, ...cels) => `<div class="ln ${cls}">${cels.join("")}</div>`;
  const aviso = (txt) => `<section class="aviso">${esc(txt)}</section>`;
  const blocoPessoa = (titulo, p, comIm = true) => `<section>
    ${linha("h63", t(titulo), c("CNPJ / CPF / NIF", p.doc), comIm ? c("Indicador Municipal (Inscrição)", p.im) : '<div class="c s1"></div>', c("Telefone", p.fone))}
    ${linha("h63", c("Nome / Nome Empresarial", p.nome, 2), c("Município / Sigla UF", p.municipio), c("Código IBGE / CEP", p.ibgeCep))}
    ${linha("h63", c("Endereço", p.endereco, 2), c("E-mail", p.email, 2))}</section>`;
  const vazio = (...xs) => xs.every((x) => x === "" || x === TRACO);
  const { nfse: N, prest: P, serv: S, issqn: I, fed: F, ibs: B, tot: T } = d;

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${previa ? "Prévia da NFS-e" : `DANFSe ${esc(N.numero)}`}</title>
<style>
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#e9edf2;color:#000}
body{font-family:"Microsoft Sans Serif",Arial,"Liberation Sans",Arimo,Helvetica,sans-serif;font-size:7pt;line-height:1.15;-webkit-print-color-adjust:exact;print-color-adjust:exact}
b,.ar{font-family:Arial,"Liberation Sans",Arimo,Helvetica,sans-serif}
.barra{display:flex;justify-content:center;padding:8px;font:13px system-ui}
.barra button{font:600 14px system-ui;padding:8px 14px;cursor:pointer}
/* Folha A4; margem de 0,20 cm até a borda de 1 pt (item 2.2.2/2.2.3); campos a partir de 0,30 cm (tabela 2.4.5). */
.pag{position:relative;width:210mm;height:297mm;margin:0 auto 12px;background:#fff;overflow:hidden}
.borda{position:absolute;left:2mm;top:2mm;width:206mm;height:293mm;border:1pt solid #000}
.corpo{position:absolute;left:3mm;top:3mm;width:204mm;height:284.7mm;display:flex;flex-direction:column}
section{border-bottom:.5pt solid #000;flex:none}
.ln{display:grid;grid-template-columns:repeat(4,1fr);overflow:hidden}
.h63{height:6.3mm}.h67{height:6.7mm}.h77{height:7.7mm}.h38{height:3.8mm}
.c{padding:.4mm .8mm 0;overflow:hidden;min-width:0}
.c b{display:block;font-size:6pt;font-weight:bold;white-space:nowrap;overflow:hidden}
.c span{display:block;font-size:7pt;white-space:nowrap;overflow:hidden}
.s1{grid-column:span 1}.s2{grid-column:span 2}.s3{grid-column:span 3}.s4{grid-column:span 4}
.tit{background:#f2f2f2}.tit b{font-size:7pt}
.sombra{background:#f2f2f2}
.id .c b{font-size:7pt}
/* Cabeçalho: 1,16 cm, sombreado (item 2.2.3) */
.cab{position:relative;height:11.6mm;background:#f2f2f2}
.cab img{position:absolute;left:1.9mm;top:1.4mm;width:40mm;height:8.5mm;object-fit:contain;object-position:left center}
.cab .tt{position:absolute;left:51.1mm;width:101.9mm;top:0;height:11.6mm;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;font-family:Arial,"Liberation Sans",Arimo,sans-serif;font-weight:bold;font-size:9pt;line-height:1.2}
.cab .tt .hom{color:#ff0000}
.cab .amb{position:absolute;left:153.2mm;width:50.8mm;top:0;height:11.6mm}
.cab .mun{height:6.4mm;font-size:8pt;overflow:hidden;padding-top:.6mm}
.cab .amb div:not(.mun){font-size:6pt;height:2.5mm;white-space:nowrap}
/* Dados da NFS-e: 2,84 cm, QR Code 1,52 cm em X 17,48 / Y 1,67 (item 2.4.3) */
.id{position:relative;height:28.6mm}
.id .ln{width:153mm;grid-template-columns:repeat(3,1fr)}
.qr{position:absolute;left:174.8mm;top:1.9mm;width:15.2mm;height:15.2mm}
.qr svg{width:15.2mm;height:15.2mm;display:block}
.qrt{position:absolute;left:155mm;top:18.8mm;width:47.2mm;font-size:6pt;line-height:1.1;text-align:center}
.desc{flex:none;min-height:6.3mm}
.desc span{white-space:pre-wrap;overflow-wrap:anywhere}
.aviso{height:3.2mm;line-height:3.2mm;text-align:center;font-family:Arial,"Liberation Sans",Arimo,sans-serif;font-weight:bold;font-size:7pt;background:#f2f2f2}
.info{flex:1 1 0;min-height:0;overflow:hidden;border-bottom:.5pt solid #000;display:flex;flex-direction:column}
.info .tx{flex:none}.info .tit{flex:none}.info .tx.outras{flex:0 1 auto;min-height:0;overflow:hidden;padding-bottom:0}
.info .tit{height:3.9mm;display:block}
.info .tx{padding:.6mm .8mm;white-space:pre-wrap;overflow-wrap:anywhere}
.canhoto{border-bottom:0}
.marca{position:absolute;left:0;right:0;top:120mm;text-align:center;font-family:Arial,"Liberation Sans",Arimo,sans-serif;font-size:72pt;color:#a6a6a6;transform:rotate(-35deg);pointer-events:none;z-index:2}
@media print{.barra{display:none}html,body{background:#fff}.pag{margin:0;page-break-after:avoid;break-after:avoid}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir ou salvar em PDF</button></div>
<div class="pag"><div class="borda"></div><div class="corpo">
<section class="cab">
  <img src="${LOGO}" alt="NFS-e">
  <div class="tt"><div>DANFSe v2.0</div><div>Documento Auxiliar da NFS-e</div>${previa || d.tpAmb === "2" ? `<div class="hom">${previa ? TXT.previa : TXT.semValidade}</div>` : ""}</div>
  <div class="amb"><div class="mun">${esc(d.cab.municipio)}</div><div>Ambiente Gerador: ${val(d.cab.ambGer)}</div><div>Tipo de Ambiente: ${val(d.cab.tpAmb)}</div></div>
</section>
<section class="id">
  ${linha("h77", c("CHAVE DE ACESSO DA NFS-e", previa ? TXT.previaChave : d.chave, 3))}
  ${linha("h67", c("NÚMERO DA NFS-e", N.numero), c("COMPETÊNCIA DA NFS-e", N.competencia), c("DATA E HORA DA EMISSÃO DA NFS-e", N.dhNfse))}
  ${linha("h67", c("NÚMERO DA DPS", N.nDps), c("SÉRIE DA DPS", N.serie), c("DATA E HORA DA EMISSÃO DA DPS", N.dhDps))}
  ${linha("h67", c("EMITENTE DA NFS-e", N.emitente, 1, "sombra"), c("SITUAÇÃO DA NFS-e", N.situacao), c("FINALIDADE", N.finalidade))}
  ${previa ? "" : `<div class="qr">${qrSvg(d.qr)}</div>`}<div class="qrt">${esc(previa ? TXT.previaQr : TXT.qr)}</div>
</section>
<section>
  ${linha("h63", t("PRESTADOR / FORNECEDOR"), c("CNPJ / CPF / NIF", P.doc), c("Indicador Municipal (Inscrição)", P.im), c("Telefone", P.fone))}
  ${linha("h63", c("Nome / Nome Empresarial", P.nome, 2), c("Município / Sigla UF", P.municipio), c("Código IBGE / CEP", P.ibgeCep))}
  ${linha("h63", c("Endereço", P.endereco, 2), c("E-mail", P.email, 2))}
  ${linha("h63", c("Simples Nacional na Data de Competência", P.simples), c("Regime de Apuração Tributária pelo SN", P.regime, 3))}
</section>
${d.toma ? blocoPessoa("TOMADOR / ADQUIRENTE", d.toma) : aviso(TXT.tomaNao)}
${d.dest ? blocoPessoa("DESTINATÁRIO DA OPERAÇÃO", d.dest, false) : aviso(d.destEhToma ? TXT.destToma : TXT.destNao)}
${d.interm ? blocoPessoa("INTERMEDIÁRIO DA OPERAÇÃO", d.interm) : aviso(TXT.intermNao)}
<section>
  ${linha("h63", t("SERVIÇO PRESTADO"), c("Código de Tributação Nacional/Municipal", S.codTrib), c("Código da NBS", S.nbs), c("Local da Prestação / Sigla UF / País", S.local))}
  ${linha("h38", `<div class="c s4"><span>${val(S.descTrib)}</span></div>`)}
  <div class="c desc"><b>Descrição do Serviço</b><span>${val(S.descricao)}</span></div>
</section>
${I ? `<section>
  ${linha("h63", t("TRIBUTAÇÃO MUNICIPAL (ISSQN)"), c("Tipo de Tributação do ISSQN", I.tipo), c("Município / Sigla UF / País de Incidência do ISSQN", I.incid, 2))}
  ${vazio(I.regEspCod === "0" ? "" : I.regEsp, I.imunidade, I.suspensao, I.processo) ? "" : linha("h63", c("Regime Especial de Tributação do ISSQN", I.regEsp), c("Tipo de Imunidade do ISSQN", I.imunidade), c("Suspensão da Exigibilidade do ISSQN", I.suspensao), c("Número Processo Suspensão", I.processo))}
  ${vazio(I.bm, I.calcBm, I.dedRed, I.descIncond) ? "" : linha("h63", c("Benefício Municipal", I.bm), c("Cálculo do BM", brl(I.calcBm)), c("Total Deduções/Reduções", brl(I.dedRed)), c("Desconto Incondicionado", brl(I.descIncond)))}
  ${linha("h63", c("BC ISSQN", brl(I.bc)), c("Alíquota Aplicada", pct(I.aliq)), c("Retenção do ISSQN", I.retencao), c("ISSQN Apurado", brl(I.apurado)))}
</section>` : aviso(TXT.semIssqn)}
<section>
  ${linha("h63", t("TRIBUTAÇÃO FEDERAL (EXCETO CBS)"), c("IRRF", brl(F.irrf)), c("Contribuição Previdenciária - Retida", brl(F.cp)), c("Contribuições Sociais - Retidas", brl(F.csll)))}
  ${F.linhaPis ? linha("h63", c("PIS - Débito Apuração Própria", brl(F.pis)), c("COFINS - Débito Apuração Própria", brl(F.cofins)), c("Descrição Contrib. Sociais - Retidas", F.descRet, 2)) : ""}
</section>
<section>
  ${linha("h63", t("TRIBUTAÇÃO IBS/CBS"), c("CST / cClassTrib", B.cst), c("Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF", B.indicador, 2))}
  ${linha("h63", c("Exclusões e Reduções da Base de Cálculo", brl(B.exclusoes)), c("Base de Cálculo Após Exclusões e Reduções", brl(B.bc)), c("Red. Alíquota IBS / Red. Alíquota CBS", B.redAliq), c("Alíquota - IBS UF / IBS Mun", B.aliqIbs))}
  ${linha("h63", c("Alíq. Efetiva Municipal - IBS", pct(B.efetMun)), c("Valor Apurado Municipal - IBS", brl(B.vMun)), c("Alíq. Efetiva Estadual - IBS", pct(B.efetUf)), c("Valor Apurado Estadual - IBS", brl(B.vUf)))}
  ${linha("h63", c("Valor Total Apurado - IBS", brl(B.vIbs)), c("Alíquota - CBS", pct(B.pCbs)), c("Alíquota Efetiva - CBS", pct(B.efetCbs)), c("Valor Total Apurado - CBS", brl(B.vCbs)))}
</section>
<section>
  ${linha("h67", t("VALOR TOTAL DA NFS-e"), c("VALOR DA OPERAÇÃO / SERVIÇO", brl(T.vServ)), c("Desconto Incondicionado", brl(T.descIncond)), c("Desconto Condicionado", brl(T.descCond)))}
  ${linha("h67", c("Total das Retenções (ISSQN / Federais)", brl(T.ret)), c("VALOR LÍQUIDO DA NFS-e", brl(T.liq)), c("Total do IBS/CBS", brl(T.ibsCbs)), c("VALOR LÍQUIDO DA NFS-e + IBS/CBS", brl(T.liqIbsCbs), 1, "sombra"))}
</section>
<div class="info"><div class="c tit"><b>INFORMAÇÕES COMPLEMENTARES</b></div>${d.info.outras ? `<div class="tx outras">${esc(d.info.outras)}</div>` : ""}<div class="tx">${esc(d.info.totais)}</div></div>
<section class="canhoto">
  ${linha("h67", '<div class="c s1"><b>DATA CIENTIFICAÇÃO:</b></div><div class="c s1"><b>IDENTIFICAÇÃO E ASSINATURA</b></div>', c("N° NFS-e / CHAVE NFS-e", d.canhoto, 2))}
</section>
</div>
${previa ? '<div class="marca" style="opacity:.35">PRÉVIA</div>' : d.cancelada ? '<div class="marca">CANCELADA</div>' : d.substituida ? '<div class="marca">SUBSTITUÍDA</div>' : ""}
</div></body></html>`;
}
