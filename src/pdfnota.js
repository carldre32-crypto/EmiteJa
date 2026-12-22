// Lê o PDF do DANFSe (padrão nacional, "DANFSe v2.0") e devolve os dados da nota no formato do formulário.
// O PDF é só a representação da nota: quando der, o EmiteJá baixa o XML pela chave de acesso (ver server.js).
import { getDocumentProxy } from "unpdf";
import { docId } from "./nfe.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const sem = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
const vazio = (s) => !s || s === "-";
const brl = (s) => { const m = String(s || "").match(/-?[\d.]+,\d{2}/); return m ? Number(m[0].replace(/\./g, "").replace(",", ".")) : undefined; };
const dataIso = (s) => { const m = String(s || "").match(/(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}:\d{2}:\d{2}))?/); return m ? `${m[3]}-${m[2]}-${m[1]}` + (m[4] ? `T${m[4]}-03:00` : "") : undefined; };

/** Textos da 1ª página com posição (x, y). */
export async function textosPdf(buf) {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const pg = await pdf.getPage(1);
  const tc = await pg.getTextContent();
  return tc.items.filter((i) => i.str && i.str.trim()).map((i) => ({ s: i.str.trim(), k: sem(i.str), x: i.transform[4], y: i.transform[5] }));
}

/** itens: saída de textosPdf. Retorna { tipo, chave, ..., dados, revisar[] } ou lança erro. */
export function lerDanfse(itens) {
  if (!itens.some((i) => /DANFSE|DOCUMENTO AUXILIAR DA NFS-E/.test(i.k))) {
    throw Object.assign(new Error("Este PDF não parece um DANFSe do padrão nacional. Use o XML da nota."), { usuario: true });
  }
  const secao = (nome) => (itens.find((i) => i.k.startsWith(nome)) || {}).y;
  const ySecoes = ["PRESTADOR", "TOMADOR", "DESTINATARIO", "INTERMEDIARIO", "SERVICO PRESTADO", "TRIBUTACAO MUNICIPAL", "TRIBUTACAO FEDERAL", "TRIBUTACAO IBS", "VALOR TOTAL DA NFS-E", "INFORMACOES COMPLEMENTARES"]
    .map(secao).filter((y) => y !== undefined).sort((a, b) => b - a);
  const fimDa = (y) => ySecoes.find((s) => s < y - 1) ?? -1;
  // Valor logo abaixo do rótulo, na mesma coluna. "dentro" limita à seção que começa nesse y.
  const valor = (rotulo, dentro) => {
    const R = sem(rotulo);
    const lim = dentro === undefined ? null : [dentro + 2, fimDa(dentro)];
    const r = itens.find((i) => i.k === R && (!lim || (i.y <= lim[0] && i.y > lim[1])));
    if (!r) return "";
    const v = itens.filter((i) => Math.abs(i.x - r.x) < 3 && i.y < r.y - 2 && i.y > r.y - 12).sort((a, b) => b.y - a.y)[0];
    return v ? v.s : "";
  };
  // Texto de várias linhas abaixo de um rótulo até a próxima seção.
  const bloco = (rotulo) => {
    const r = itens.find((i) => i.k === sem(rotulo));
    if (!r) return "";
    const fim = fimDa(r.y);
    return itens.filter((i) => Math.abs(i.x - r.x) < 3 && i.y < r.y - 2 && i.y > fim).sort((a, b) => b.y - a.y).map((i) => i.s).join(" ").trim();
  };

  const revisar = [];
  const ySecTom = secao("TOMADOR"), ySecPre = secao("PRESTADOR");
  const chave = (itens.map((i) => i.s.replace(/\s/g, "")).find((s) => /^[0-9A-Z]{50}$/.test(s)) || "");
  const tpAmb = Number((itens.find((i) => /^TIPO DE AMBIENTE:/.test(i.k)) || { s: "" }).s.replace(/\D/g, "")) || undefined;

  // Tomador
  const docT = docId(valor("CNPJ / CPF / NIF", ySecTom));
  const [ibge, cep] = valor("Código IBGE / CEP", ySecTom).split("/").map((s) => dig(s));
  const partes = valor("Endereço", ySecTom).split(",").map((s) => s.trim()).filter(Boolean);
  const toma = vazio(docT) ? {} : {
    doc: docT, nome: valor("Nome / Nome Empresarial", ySecTom), fone: vazio(valor("Telefone", ySecTom)) ? "" : dig(valor("Telefone", ySecTom)),
    email: vazio(valor("E-mail", ySecTom)) ? "" : valor("E-mail", ySecTom),
    cep: cep || "", cMun: ibge && ibge.length === 7 ? ibge : "",
    logradouro: partes[0] || "", numero: partes.length > 2 ? partes[1] : "", complemento: partes.length > 3 ? partes.slice(2, -1).join(", ") : "",
    bairro: partes.length > 1 ? partes[partes.length - 1] : "",
  };
  if (toma.doc && partes.length < 3) revisar.push("endereço do cliente");

  const [ctn, ctm] = valor("Código de Tributação Nacional/Municipal").split("/").map((s) => dig(s));
  const nbs = dig(valor("Código da NBS"));
  const aliq = valor("Alíquota Aplicada");
  const ret = sem(valor("Retenção do ISSQN"));
  const [cst, cClassTrib] = valor("CST / cClassTrib").split("/").map((s) => dig(s));
  const cIndOp = dig(valor("Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF").split("/")[0]);
  const obs = bloco("INFORMAÇÕES COMPLEMENTARES").replace(/Totais aproximados dos Tributos[^;]*(;[^;]*){0,3};?/i, "").trim();

  const dados = {
    toma, descricao: bloco("Descrição do Serviço"),
    valor: brl(valor("VALOR DA OPERAÇÃO / SERVIÇO")) ?? brl(valor("VALOR TOTAL DA NFS-e")),
    cTribNac: ctn && ctn.length === 6 ? ctn : "", cTribMun: ctm || "", cNBS: nbs.length === 9 ? nbs : "",
    aliquota: vazio(aliq) ? undefined : Number(aliq.replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, "")) || undefined,
    retencao: /^RETIDO/.test(ret) ? 2 : /N[AÃ]O RETIDO/.test(ret) ? 1 : undefined,
    competencia: dataIso(valor("COMPETÊNCIA DA NFS-e")),
    observacoes: obs,
    ...(cst && cClassTrib ? { ibsCbs: { cst, cClassTrib, cIndOp: cIndOp.length === 6 ? cIndOp : "" } } : {}),
  };
  if (!dados.descricao) revisar.push("descrição");
  if (!(dados.valor > 0)) revisar.push("valor");
  if (!dados.cTribNac) revisar.push("código de tributação");
  if (!/RETIDO/.test(ret)) revisar.push("retenção do ISS");
  const local = sem(valor("Local da Prestação / Sigla UF / País")), cidade = sem(valor("Município / Sigla UF", ySecPre));
  if (local && cidade && !local.startsWith(cidade)) revisar.push("local da prestação (o PDF mostra " + valor("Local da Prestação / Sigla UF / País") + ")");

  return {
    tipo: "nfse", origemPdf: true, chave, tpAmb, cnpjEmitente: docId(valor("CNPJ / CPF / NIF", ySecPre)),
    numero: valor("NÚMERO DA NFS-e"), dhEmi: dataIso(valor("DATA E HORA DA EMISSÃO DA NFS-e")),
    cliente: toma.nome || "Não identificado", total: dados.valor, dados, revisar,
  };
}
