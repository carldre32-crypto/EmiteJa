// Emissão em lote: lê notas já emitidas (as guardadas pelo EmiteJá ou XMLs importados)
// e devolve os dados no mesmo formato do formulário, para emitir de novo neste mês.

const unesc = (s) => String(s ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
import { docId } from "./nfe.js";

/** Conteúdo de todas as tags <nome> (com ou sem prefixo de namespace). */
function blocos(xml, nome) {
  const re = new RegExp(`<(?:[\\w-]+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${nome}>`, "g");
  return [...String(xml || "").matchAll(re)].map((m) => m[1]);
}
const bloco = (xml, nome) => blocos(xml, nome)[0] || "";
const v = (xml, nome) => unesc(bloco(xml, nome)).trim();
const num = (s) => (s === "" || s == null ? undefined : Number(s));

function lerNfse(xml) {
  const inf = bloco(xml, "infDPS");
  const prest = bloco(inf, "prest");
  const t = bloco(inf, "toma");
  const end = bloco(t, "end");
  const serv = bloco(inf, "serv");
  const cServ = bloco(serv, "cServ");
  const tribMun = bloco(bloco(inf, "valores"), "tribMun");
  const chaveNfse = (String(xml).match(/<infNFSe[^>]*Id="NFS([0-9A-Z]{50})"/) || [])[1];
  const dados = {
    toma: t ? {
      doc: v(t, "CNPJ") || v(t, "CPF"), nome: v(t, "xNome"), email: v(t, "email"), fone: v(t, "fone"),
      cep: v(end, "CEP"), logradouro: v(end, "xLgr"), numero: v(end, "nro"), complemento: v(end, "xCpl"),
      bairro: v(end, "xBairro"), cMun: v(end, "cMun"),
    } : {},
    descricao: v(cServ, "xDescServ"), valor: num(v(bloco(inf, "vServPrest"), "vServ")),
    cTribNac: v(cServ, "cTribNac"), cTribMun: v(cServ, "cTribMun"), cNBS: v(cServ, "cNBS"),
    aliquota: num(v(tribMun, "pAliq")), retencao: Number(v(tribMun, "tpRetISSQN") || 1),
    cLocPrestacao: v(bloco(serv, "locPrest"), "cLocPrestacao") || undefined,
    competencia: v(inf, "dCompet") || undefined, observacoes: v(bloco(serv, "infoCompl"), "xInfComp"),
  };
  const ibs = bloco(inf, "IBSCBS"), tribIbs = bloco(bloco(ibs, "valores"), "trib");
  if (v(tribIbs, "CST") && v(tribIbs, "cClassTrib")) dados.ibsCbs = { cst: v(tribIbs, "CST"), cClassTrib: v(tribIbs, "cClassTrib"), cIndOp: v(ibs, "cIndOp") };
  return {
    tipo: "nfse", cnpjEmitente: docId(v(prest, "CNPJ")), dhEmi: v(inf, "dhEmi"),
    chave: (String(xml).match(/<infDPS[^>]*Id="(DPS[0-9A-Z]{42})"/) || [])[1] || chaveNfse,
    numero: v(xml, "nNFSe") || v(inf, "nDPS"), tpAmb: Number(v(inf, "tpAmb")) || undefined,
    cliente: dados.toma.nome || "Não identificado", total: dados.valor, dados,
  };
}

function lerNfe(xml) {
  const inf = bloco(xml, "infNFe");
  const ide = bloco(inf, "ide");
  const dest = bloco(inf, "dest");
  const end = bloco(dest, "enderDest");
  const itens = blocos(inf, "det").map((d, i) => {
    const p = bloco(d, "prod");
    return { codigo: v(p, "cProd") || String(i + 1), descricao: v(p, "xProd"), ncm: v(p, "NCM"), unidade: v(p, "uCom") || "UN",
      qtd: Number(v(p, "qCom")), vu: Number(v(p, "vUnCom")) };
  });
  const dados = {
    dest: { doc: v(dest, "CNPJ") || v(dest, "CPF"), nome: v(dest, "xNome"), ie: v(dest, "IE"), email: v(dest, "email"),
      cep: v(end, "CEP"), logradouro: v(end, "xLgr"), numero: v(end, "nro"), complemento: v(end, "xCpl"),
      bairro: v(end, "xBairro"), municipio: v(end, "xMun"), uf: v(end, "UF"), cMun: v(end, "cMun"), fone: v(end, "fone") },
    itens, pagamento: v(bloco(inf, "detPag"), "tPag") || "17", presenca: Number(v(ide, "indPres") || 1),
    frete: Number(v(bloco(inf, "transp"), "modFrete") || 9), consumidorFinal: num(v(ide, "indFinal")),
    observacoes: v(bloco(inf, "infAdic"), "infCpl"),
  };
  const homolog = /SEM VALOR FISCAL/i.test(dados.dest.nome);
  return {
    tipo: "nfe", cnpjEmitente: docId(v(bloco(inf, "emit"), "CNPJ")), dhEmi: v(ide, "dhEmi"),
    chave: (String(xml).match(/<infNFe[^>]*Id="NFe([0-9A-Z]{44})"/) || [])[1], numero: v(ide, "nNF"), tpAmb: Number(v(ide, "tpAmb")) || undefined,
    cliente: dados.dest.nome, total: Number(v(bloco(inf, "ICMSTot"), "vNF")) || undefined, dados,
    aviso: homolog ? "Nota de homologação: o nome do cliente no XML é o texto de teste. Confira o nome antes de emitir." : undefined,
  };
}

/** Lê um XML de NFS-e nacional (NFSe ou DPS) ou de NF-e (nfeProc ou NFe). */
export function lerXmlNota(xml) {
  xml = String(xml || "").replace(/^﻿/, "");
  if (/<(?:[\w-]+:)?infDPS[\s>]/.test(xml)) return lerNfse(xml);
  if (/<(?:[\w-]+:)?infNFe[\s>]/.test(xml)) return lerNfe(xml);
  throw Object.assign(new Error("Não é XML de NFS-e do Emissor Nacional nem de NF-e."), { usuario: true });
}
