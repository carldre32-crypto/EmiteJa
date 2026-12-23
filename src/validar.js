// Validação automática de uma nota já guardada. Cada conferência diz o tipo do problema:
// "dados" (inconsistência entre XML, índice e arquivos), "apresentacao" (PDF/QR Code) ou "comunicacao" (consulta à API falhou).
// Nada aqui altera arquivos fiscais: só lê e compara.
import { textoNoDas } from "./ibscbs-previa.js";
import crypto from "node:crypto";
import { SignedXml } from "xml-crypto";
import { DOMParser } from "@xmldom/xmldom";
import { getDocumentProxy } from "unpdf";
import { URL_CONSULTA } from "./danfse.js";
import * as lc214 from "./lc214.js";

const DSIG = "http://www.w3.org/2000/09/xmldsig#";
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const grupo = (xml, n) => (String(xml).match(new RegExp(`<(?:\\w+:)?${n}[\\s>][\\s\\S]*?</(?:\\w+:)?${n}>`)) || [""])[0];
const tag = (xml, n) => { const m = String(xml).match(new RegExp(`<(?:\\w+:)?${n}>([^<]*)</(?:\\w+:)?${n}>`)); return m ? m[1].trim() : ""; };
const tiraDps = (xml) => String(xml).replace(/<(?:\w+:)?DPS[\s>][\s\S]*?<\/(?:\w+:)?DPS>/, "");
const num = (v) => (v === "" || v == null ? null : Math.round(Number(v) * 100) / 100);

/** Confere as assinaturas digitais do XML (devolve lista { de, ok }). */
export function assinaturas(xml) {
  const doc = new DOMParser().parseFromString(String(xml), "text/xml");
  const sigs = doc.getElementsByTagNameNS(DSIG, "Signature");
  const out = [];
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    const c = (s.getElementsByTagNameNS(DSIG, "X509Certificate")[0]?.textContent || "").replace(/\s+/g, "");
    let ok = false;
    try {
      const pem = "-----BEGIN CERTIFICATE-----\n" + c.match(/.{1,64}/g).join("\n") + "\n-----END CERTIFICATE-----\n";
      const sx = new SignedXml({ publicCert: pem, getCertFromKeyInfo: () => null });
      sx.loadSignature(s); ok = sx.checkSignature(String(xml));
    } catch { ok = false; }
    out.push({ de: s.parentNode?.localName || "?", ok });
  }
  return out;
}

async function textoPdf(buf) {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  let t = "";
  for (let p = 1; p <= pdf.numPages; p++) t += " " + (await (await pdf.getPage(p)).getTextContent()).items.map((i) => i.str).join(" ");
  return t.replace(/\s+/g, " ");
}
const brl = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDoc = (d) => (d.length === 14 ? d.replace(/^(\w{2})(\w{3})(\w{3})(\w{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d);

/**
 * reg: registro da nota; loja: loja da empresa; opts.consultar: função async (tpAmb, chave) => xml oficial (ou null para não consultar);
 * opts.pdf: função async que devolve o PDF (Buffer) do DANFSe.
 */
export async function validarNfse(reg, loja, opts = {}) {
  const itens = [];
  const add = (conferencia, ok, tipo, detalhe, fundamentos) => itens.push({ conferencia, ok, tipo, detalhe, ...(fundamentos?.length ? { fundamentos } : {}) });
  const xml = loja.lerXml(reg, "nfse");

  // 1. Autorização
  if (!xml) {
    add("NFS-e autorizada", false, "dados", reg.status === "autorizada" ? "A nota está como autorizada, mas o XML da NFS-e não está guardado." : `Situação no EmiteJá: ${reg.status}. Não há XML de NFS-e.`);
    return resumo(itens);
  }
  const inf = grupo(xml, "infNFSe"), nf = tiraDps(inf), dps = grupo(inf, "infDPS");
  const chaveXml = (xml.match(/<(?:\w+:)?infNFSe[^>]*Id="NFS([0-9A-Z]{50})"/) || [])[1] || "";
  add("NFS-e autorizada", !!chaveXml && !!tag(nf, "nNFSe"), "dados", chaveXml ? `XML da NFS-e nº ${tag(nf, "nNFSe")} guardado (gerado em ${tag(nf, "dhProc") || "?"}).` : "O XML guardado não tem o grupo infNFSe com chave de acesso.");
  if (opts.consultar && chaveXml) {
    try {
      const oficial = await opts.consultar(reg.tpAmb, chaveXml);
      add("Confere com a consulta oficial", sha256(Buffer.from(oficial.trim())) === sha256(Buffer.from(xml.trim())) || grupo(oficial, "infNFSe") === inf, "dados",
        grupo(oficial, "infNFSe") === inf ? "O Emissor Nacional devolveu a mesma NFS-e." : "O XML devolvido pelo Emissor Nacional é diferente do guardado.");
    } catch (e) { add("Confere com a consulta oficial", false, "comunicacao", "Não consegui consultar o Emissor Nacional: " + e.message); }
  }

  // 2. Chave de acesso
  add("Chave de acesso", !!chaveXml && (!reg.chaveNfse || reg.chaveNfse === chaveXml), "dados",
    !reg.chaveNfse ? `O índice não tem a chave; a do XML é ${chaveXml}.` : reg.chaveNfse === chaveXml ? `Chave ${chaveXml} confere com o XML.` : `Índice: ${reg.chaveNfse}; XML: ${chaveXml}.`);
  const nn = tag(nf, "nNFSe");
  if (reg.nNFSe && nn && String(reg.nNFSe) !== nn) add("Número da NFS-e", false, "dados", `Índice: ${reg.nNFSe}; XML: ${nn}.`);
  const idDps = (dps.match(/Id="(DPS[0-9A-Z]+)"/) || [])[1] || (inf.match(/Id="(DPS[0-9A-Z]+)"/) || [])[1];
  if (idDps && idDps !== reg.chave) add("DPS de origem", false, "dados", `A NFS-e foi gerada pela ${idDps}, mas o registro é da ${reg.chave}.`);

  // 3. Ambiente
  const tpAmb = Number(tag(dps, "tpAmb")), ambGer = tag(nf, "ambGer");
  const pastaOk = loja.pastaNota(reg).includes(tpAmb === 1 ? "producao" : "homologacao");
  add("Ambiente", tpAmb === Number(reg.tpAmb) && pastaOk, "dados",
    `XML: ${tpAmb === 1 ? "produção" : tpAmb === 2 ? "homologação" : "?"}${ambGer ? ` (ambiente gerador ${ambGer})` : ""}; índice: ${reg.tpAmb === 1 ? "produção" : "homologação"}${pastaOk ? "" : "; a pasta da nota é de outro ambiente"}.`);

  // 4. XML preservado (hash e assinaturas)
  const man = loja.manifesto(reg)["nfse.xml"];
  const bruto = loja.lerArquivo(reg, "nfse.xml");
  if (man) add("XML original preservado", sha256(bruto) === man.sha256, "dados", sha256(bruto) === man.sha256 ? "O arquivo é o mesmo gravado em " + new Date(man.gravadoEm).toLocaleString("pt-BR") + "." : "O arquivo foi alterado depois de gravado (o SHA-256 não confere).");
  else add("XML original preservado", false, "dados", "Sem registro de hash para este arquivo (nota anterior à organização das pastas).");
  const sigs = assinaturas(xml);
  add("Assinaturas digitais", sigs.length > 0 && sigs.every((s) => s.ok), "dados",
    sigs.length ? sigs.map((s) => `${s.de}: ${s.ok ? "válida" : "inválida"}`).join("; ") : "O XML não tem assinatura digital.");

  // 5. Valores tributários: o que foi enviado na DPS × o que a NFS-e traz × índice
  const vServ = num(tag(grupo(dps, "vServPrest"), "vServ"));
  const difs = [];
  if (vServ !== null && reg.total != null && num(reg.total) !== vServ) difs.push(`valor do serviço no índice ${brl(reg.total)} × XML ${brl(vServ)}`);
  const guardada = loja.lerDps(reg), enviada = guardada?.xml, manDps = guardada && loja.manifesto(reg)[guardada.nome];
  const intacta = !manDps || sha256(loja.lerArquivo(reg, guardada.nome)) === manDps.sha256;
  if (guardada && guardada.exata !== null) add("DPS guardada é a autorizada", guardada.exata && intacta, "dados", !intacta ? `O arquivo ${guardada.nome} foi alterado depois de gravado (o SHA-256 não confere).` : guardada.exata
    ? `O arquivo ${guardada.nome} tem a mesma assinatura da DPS que está dentro da NFS-e.`
    : "Nenhuma DPS guardada tem a assinatura da DPS que está dentro da NFS-e: ela foi enviada por outro sistema ou o arquivo se perdeu. Vale o XML da NFS-e.");
  if (!guardada) add("DPS guardada é a autorizada", false, "dados", "A DPS transmitida não está guardada na pasta da nota: não dá para comparar o que foi enviado com a NFS-e. Vale o XML da NFS-e.");
  if (enviada && /infDPS/.test(enviada)) {
    const env = grupo(enviada, "infDPS");
    for (const t of ["vServ", "pAliq", "tpRetISSQN", "tribISSQN", "vDescIncond", "vDescCond", "pTotTribSN", "CST", "cClassTrib"]) {
      const a = tag(env, t), b = tag(dps, t);
      if (a !== b && !(num(a) !== null && num(a) === num(b))) difs.push(`${t}: enviado ${a || "vazio"} × NFS-e ${b || "vazio"}`);
    }
  }
  const vLiq = num(tag(grupo(nf, "valores"), "vLiq"));
  add("Valores tributários", !difs.length, "dados", difs.length ? difs.join("; ") + "." : `Serviço ${vServ !== null ? brl(vServ) : "?"}${vLiq !== null ? `, líquido ${brl(vLiq)}` : ""}: conferem entre ${guardada ? "DPS enviada, " : ""}NFS-e e índice.`);

  // 5b. Reforma tributária: cClassTrib, redução de IBS/CBS e base legal na LC 214/2025 (com link para o PDF grifado).
  conferirIbsCbs(dps, nf, add, opts.token);

  // 6. QR Code e 7. PDF × XML
  const qr = URL_CONSULTA + chaveXml;
  add("QR Code", /^[0-9A-Z]{50}$/.test(chaveXml), "apresentacao", `O QR Code do DANFSe aponta para ${qr} (endereço da NT 008/2026), montado com a chave do XML.`);
  if (opts.pdf) {
    try {
      const t = await textoPdf(await opts.pdf());
      const falta = [];
      const esperado = { "chave de acesso": chaveXml, "número da NFS-e": nn, "CNPJ do prestador": fmtDoc(tag(grupo(dps, "prest"), "CNPJ")), "documento do tomador": fmtDoc(tag(grupo(dps, "toma"), "CNPJ") || tag(grupo(dps, "toma"), "CPF")),
        "valor do serviço": vServ !== null ? brl(vServ) : "", "valor líquido": vLiq !== null ? brl(vLiq) : "" };
      for (const [k, v] of Object.entries(esperado)) if (v && !t.includes(v)) falta.push(`${k} (${v})`);
      if (tpAmb === 2 && !/SEM VALIDADE JUR[IÍ]DICA/i.test(t)) falta.push('aviso "NFS-e SEM VALIDADE JURÍDICA" da homologação');
      add("PDF confere com o XML", !falta.length, "apresentacao", falta.length ? "Não achei no PDF: " + falta.join("; ") + "." : "Chave, número, CNPJs e valores do PDF conferem com o XML.");
    } catch (e) { add("PDF confere com o XML", false, "apresentacao", "Não consegui gerar ou ler o PDF: " + e.message); }
  }
  return resumo(itens);
}

/** Confere o tratamento de IBS/CBS da nota com a tabela oficial de cClassTrib e aponta a base legal. */
export function conferirIbsCbs(dps, nf, add, token) {
  const dIbs = grupo(dps, "IBSCBS"), nIbs = grupo(nf, "IBSCBS");
  const g = grupo(grupo(dIbs, "valores"), "trib");
  const cClass = tag(g, "cClassTrib"), cst = tag(g, "CST");
  const cNBS = tag(grupo(dps, "cServ"), "cNBS");
  const possiveis = cNBS ? lc214.possiveisPorNbs(cNBS, { token, cTribNac: tag(grupo(dps, "cServ"), "cTribNac") }) || [] : [];
  // Simples puro e MEI: o cClassTrib só identifica o serviço; a redução não muda o imposto, que é o do DAS.
  const reg = grupo(grupo(dps, "prest"), "regTrib"), op = tag(reg, "opSimpNac");
  const texto = textoNoDas(op === "2" ? "mei" : op === "3" ? Number(tag(reg, "regApIBSCBSSN") || 1) : null, Number(tag(dps, "dCompet").slice(0, 4)));
  const noDas = texto ? " " + texto : "";
  const comReducao = possiveis.filter((f) => f.temReducao && f.cClassTrib !== cClass);
  const sugestao = comReducao.length
    ? ` Pelo NBS ${cNBS}, a tabela oficial também admite: ${comReducao.map((f) => `${f.cClassTrib} (${f.reducao}, ${f.lc214})`).join("; ")}. Confira se a empresa se enquadra.`
    : "";
  if (!cClass) {
    add("IBS/CBS e base legal", true, "tributario", `A nota não informa cClassTrib de IBS/CBS.${sugestao}`, comReducao);
    return;
  }
  const f = lc214.fundamento(cClass, { nbs: cNBS, token });
  if (!f) { add("IBS/CBS e base legal", false, "tributario", `O cClassTrib ${cClass} não existe na tabela oficial (IT 2025.002).`); return; }
  const probl = [];
  if (cst && cst !== f.cst) probl.push(`o CST informado é ${cst}, mas o cClassTrib ${cClass} pertence ao CST ${f.cst} (${f.cstDescricao})`);
  if (!f.nfse) probl.push(`o cClassTrib ${cClass} não é admitido na NFS-e pela tabela oficial`);
  if (cClass !== "000001" && cNBS && possiveis.length && !possiveis.some((x) => x.cClassTrib === cClass)) probl.push(`a tabela oficial não admite o cClassTrib ${cClass} para o NBS ${cNBS}`);
  // Percentuais de redução que o Emissor Nacional aplicou na NFS-e × os da tabela.
  const vals = grupo(nIbs, "valores");
  const pr = { "da CBS": tag(grupo(vals, "fed"), "pRedAliqCBS"), "do IBS estadual": tag(grupo(vals, "uf"), "pRedAliqUF"), "do IBS municipal": tag(grupo(vals, "mun"), "pRedAliqMun") };
  const esperado = { "da CBS": f.pRedCBS, "do IBS estadual": f.pRedIBSUF, "do IBS municipal": f.pRedIBSMun };
  for (const [k, v] of Object.entries(pr)) if (v !== "" && num(v) !== num(esperado[k])) probl.push(`a redução ${k} na NFS-e é ${String(num(v)).replace(".", ",")}%, mas a tabela prevê ${esperado[k]}%`);
  const base = f.temReducao ? `${f.reducao[0].toUpperCase() + f.reducao.slice(1)}: ${f.descricao}. Base legal: ${f.lc214}${f.itemAnexo ? `, Anexo ${f.itemAnexo.replace("/", ", item ")}` : ""}.` : `cClassTrib ${cClass} (${f.descricao}), sem redução de alíquota.${f.artigo ? ` Base legal: ${f.lc214}.` : ""}`;
  add("IBS/CBS e base legal", !probl.length, "tributario", (probl.length ? "Atenção: " + probl.join("; ") + ". " : "") + base + (f.temReducao ? "" : sugestao) + noDas, [f, ...comReducao].filter((x) => x.pagina));
}

function resumo(itens) {
  const falhas = itens.filter((i) => !i.ok);
  return { ok: !falhas.length, quando: new Date().toISOString(), porTipo: { dados: falhas.filter((i) => i.tipo === "dados").length, apresentacao: falhas.filter((i) => i.tipo === "apresentacao").length, comunicacao: falhas.filter((i) => i.tipo === "comunicacao").length, tributario: falhas.filter((i) => i.tipo === "tributario").length }, itens };
}
