// Certificado A1, assinatura XML e comunicação com a SEFAZ (SVAN, que atende o Pará).
import https from "node:https";
import tls from "node:tls";
import fs from "node:fs";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";

// Pará (e Maranhão) são autorizados pela SEFAZ Virtual do Ambiente Nacional (SVAN).
export const URLS = {
  1: {
    status: "https://www.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx",
    autorizacao: "https://www.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx",
    retAutorizacao: "https://www.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
    consulta: "https://www.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    evento: "https://www.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
  },
  2: {
    status: "https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx",
    autorizacao: "https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx",
    retAutorizacao: "https://hom.sefazvirtual.fazenda.gov.br/NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
    consulta: "https://hom.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
    evento: "https://hom.sefazvirtual.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
  },
};
const WSDL = {
  status: "NFeStatusServico4", autorizacao: "NFeAutorizacao4", retAutorizacao: "NFeRetAutorizacao4",
  consulta: "NFeConsultaProtocolo4", evento: "NFeRecepcaoEvento4",
};
const NS = "http://www.portalfiscal.inf.br/nfe";

// ---------- certificado ----------
export function abrirCertificado(pfxBuffer, senha) {
  // Três erros diferentes: arquivo que não é .pfx (ou está danificado), senha errada e outra falha de leitura.
  // Certificado vencido não é erro de abertura: abre, e a emissão é que fica bloqueada (problemaValidade).
  let asn1, p12;
  try { asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfxBuffer.toString("binary"))); }
  catch { throw Object.assign(new Error("Este arquivo não é um certificado .pfx válido ou está danificado. Escolha o arquivo .pfx (ou .p12) do certificado A1."), { usuario: true, erroCert: "arquivo" }); }
  try { p12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha); }
  catch (e) {
    if (/password|MAC/i.test(String(e && e.message))) throw Object.assign(new Error("Senha do certificado incorreta. Confira a senha e tente de novo."), { usuario: true, erroCert: "senha" });
    throw Object.assign(new Error("Não consegui ler o certificado. Confira se o arquivo é o .pfx do A1."), { usuario: true, erroCert: "leitura" });
  }
  const keyBag = (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || [])[0]
    || (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  if (!keyBag || !certBags.length) throw Object.assign(new Error("O arquivo não tem chave privada e certificado."), { usuario: true });
  // Certificado do titular = o que tem a mesma chave pública da chave privada.
  const key = keyBag.key;
  const certBag = certBags.find((b) => b.cert.publicKey.n && b.cert.publicKey.n.equals(key.n)) || certBags[0];
  const cert = certBag.cert;
  const cn = (cert.subject.getField("CN") || {}).value || "";
  const cnpj = (cn.toUpperCase().match(/:([0-9A-Z]{12}[0-9]{2})(?![0-9A-Z])/) || [])[1] || "";
  return {
    pfx: pfxBuffer,
    senha,
    keyPem: forge.pki.privateKeyToPem(key),
    certPem: forge.pki.certificateToPem(cert),
    // Cadeia completa (titular + intermediárias), lida em PEM: funciona mesmo com .pfx antigos (RC2/3DES).
    chainPem: [cert, ...certBags.map((b) => b.cert).filter((c) => c !== cert)].map((c) => forge.pki.certificateToPem(c)).join(""),
    certB64: forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()),
    titular: cn,
    cnpj,
    cpf: cnpj ? "" : (cn.match(/:(\d{11})$/) || [])[1] || "",
    validade: cert.validity.notAfter,
    validoDesde: cert.validity.notBefore,
  };
}

const dataCert = (d) => new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Belem" });
/**
 * Prazo de validade do certificado (já aberto, senha certa). Devolve null quando vale agora, ou a mensagem para o
 * usuário quando venceu ou ainda não começou a valer. Senha errada e arquivo ilegível são outros erros, da abertura.
 */
export function problemaValidade(c, agora = new Date()) {
  if (!c || !c.validade) return null;
  const quem = c.titular ? ` (${c.titular})` : "";
  if (agora.getTime() > new Date(c.validade).getTime())
    return `O certificado digital${quem} venceu em ${dataCert(c.validade)}. Emissão e cancelamento estão bloqueados: renove o certificado e abra o novo em Configuração.`;
  if (c.validoDesde && agora.getTime() < new Date(c.validoDesde).getTime())
    return `O certificado digital${quem} só começa a valer em ${dataCert(c.validoDesde)}. Emissão e cancelamento estão bloqueados até lá.`;
  return null;
}

// ---------- assinatura ----------
export function assinar(xml, tagNome, cert, alg = "sha1") {
  const sha256 = alg === "sha256";
  const sig = new SignedXml({
    privateKey: cert.keyPem,
    publicCert: cert.certPem,
    signatureAlgorithm: sha256 ? "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256" : "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
  });
  sig.addReference({
    xpath: `//*[local-name(.)='${tagNome}']`,
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"],
    digestAlgorithm: sha256 ? "http://www.w3.org/2001/04/xmlenc#sha256" : "http://www.w3.org/2000/09/xmldsig#sha1",
  });
  sig.getKeyInfoContent = () => `<X509Data><X509Certificate>${cert.certB64}</X509Certificate></X509Data>`;
  sig.computeSignature(xml, { location: { reference: `//*[local-name(.)='${tagNome}']`, action: "after" } });
  return sig.getSignedXml();
}

// ---------- transporte ----------
let caExtra = null;
export const caList = () => caExtra;
export function carregarCAs(arquivoExtra, embutidos = []) {
  const lista = [...tls.rootCertificates, ...embutidos];
  try { if (typeof tls.getCACertificates === "function") lista.push(...tls.getCACertificates("system")); } catch {}
  try { if (arquivoExtra && fs.existsSync(arquivoExtra)) lista.push(fs.readFileSync(arquivoExtra, "utf8")); } catch {}
  caExtra = lista;
}

function post(url, corpo, cert, timeoutMs = 30000) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: u.hostname, path: u.pathname, method: "POST",
      key: cert.keyPem, cert: cert.chainPem || cert.certPem, ca: caExtra || undefined,
      headers: { "Content-Type": "application/soap+xml; charset=utf-8", "Content-Length": Buffer.byteLength(corpo) },
      timeout: timeoutMs,
    }, (res) => {
      let dados = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (dados += c));
      res.on("end", () => resolve({ status: res.statusCode, corpo: dados }));
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("A SEFAZ não respondeu a tempo."), { code: "TIMEOUT" })));
    req.on("error", (e) => {
      // Erros antes de qualquer envio: a nota com certeza não chegou à SEFAZ.
      e.naoEnviado = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"].includes(e.code) || /certificate|CERT_|self.signed|unable to verify/i.test(e.message + (e.code || ""));
      if (/certificate|CERT_|self.signed|unable to verify/i.test(e.message + (e.code || ""))) {
        e.message = "Não consegui validar o certificado do site da SEFAZ. Veja 'Certificados da SEFAZ' no guia de instalação. (" + e.message + ")";
      }
      reject(e);
    });
    req.end(corpo);
  });
}

function envelope(servico, conteudo) {
  return `<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/${WSDL[servico]}">${conteudo}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;
}

async function chamar(servico, tpAmb, conteudo, cert) {
  const r = await post(URLS[tpAmb][servico], envelope(servico, conteudo), cert);
  if (r.status >= 400 && !/cStat/.test(r.corpo)) {
    throw new Error(`A SEFAZ respondeu com erro HTTP ${r.status}.`);
  }
  return r.corpo;
}

// ---------- leitura das respostas ----------
export function campo(xml, nome) {
  const m = String(xml).match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : null;
}
function bloco(xml, nome) {
  const m = String(xml).match(new RegExp(`<(?:\\w+:)?${nome}[\\s>][\\s\\S]*?</(?:\\w+:)?${nome}>`));
  return m ? m[0] : null;
}

// ---------- serviços ----------
export async function status(tpAmb, cUF, cert) {
  const x = await chamar("status", tpAmb, `<consStatServ xmlns="${NS}" versao="4.00"><tpAmb>${tpAmb}</tpAmb><cUF>${cUF}</cUF><xServ>STATUS</xServ></consStatServ>`, cert);
  return { cStat: campo(x, "cStat"), xMotivo: campo(x, "xMotivo") };
}

/** Envia a NF-e assinada em modo síncrono e devolve o resultado + o nfeProc quando autorizada. */
export async function autorizar(tpAmb, nfeAssinada, cert) {
  const idLote = String(Date.now()).slice(-15);
  const corpo = `<enviNFe xmlns="${NS}" versao="4.00"><idLote>${idLote}</idLote><indSinc>1</indSinc>${nfeAssinada.replace(/^<\?xml[^>]*>/, "")}</enviNFe>`;
  let x = await chamar("autorizacao", tpAmb, corpo, cert);
  let cStatLote = campo(x, "cStat");
  // Se a SEFAZ processar em modo assíncrono (103), busca o recibo.
  if (cStatLote === "103") {
    const nRec = campo(x, "nRec");
    for (const espera of [2000, 3000, 5000, 8000]) {
      await new Promise((r) => setTimeout(r, espera));
      x = await chamar("retAutorizacao", tpAmb, `<consReciNFe xmlns="${NS}" versao="4.00"><tpAmb>${tpAmb}</tpAmb><nRec>${nRec}</nRec></consReciNFe>`, cert);
      cStatLote = campo(x, "cStat");
      if (cStatLote !== "105") break;
    }
  }
  const prot = bloco(x, "protNFe");
  if (!prot) return { autorizada: false, cStat: cStatLote, xMotivo: campo(x, "xMotivo"), resposta: x };
  const cStat = campo(prot, "cStat");
  const autorizada = cStat === "100" || cStat === "150";
  const nfeProc = autorizada
    ? `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00">${nfeAssinada.replace(/^<\?xml[^>]*>/, "")}${prot.replace(/^<(\w+:)?protNFe/, "<protNFe").replace(/<\/(\w+:)?protNFe>$/, "</protNFe>")}</nfeProc>`
    : null;
  return { autorizada, cStat, xMotivo: campo(prot, "xMotivo"), nProt: campo(prot, "nProt"), dhRecbto: campo(prot, "dhRecbto"), nfeProc, resposta: x };
}

export async function consultar(tpAmb, chave, cert) {
  const x = await chamar("consulta", tpAmb, `<consSitNFe xmlns="${NS}" versao="4.00"><tpAmb>${tpAmb}</tpAmb><xServ>CONSULTAR</xServ><chNFe>${chave}</chNFe></consSitNFe>`, cert);
  return { cStat: campo(x, "cStat"), xMotivo: campo(x, "xMotivo"), nProt: campo(bloco(x, "protNFe") || "", "nProt"), resposta: x };
}

export async function cancelar(tpAmb, { chave, nProt, cnpj, justificativa, dhEvento, cOrgao }, cert) {
  const id = `ID110111${chave}01`;
  const evento = `<evento xmlns="${NS}" versao="1.00"><infEvento Id="${id}"><cOrgao>${cOrgao}</cOrgao><tpAmb>${tpAmb}</tpAmb>` +
    `<CNPJ>${cnpj}</CNPJ><chNFe>${chave}</chNFe><dhEvento>${dhEvento}</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento>` +
    `<verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Cancelamento</descEvento><nProt>${nProt}</nProt>` +
    `<xJust>${justificativa}</xJust></detEvento></infEvento></evento>`;
  const assinado = assinar(evento, "infEvento", cert);
  const x = await chamar("evento", tpAmb, `<envEvento xmlns="${NS}" versao="1.00"><idLote>${String(Date.now()).slice(-15)}</idLote>${assinado}</envEvento>`, cert);
  const ret = bloco(x, "retEvento") || x;
  const cStat = campo(ret, "cStat");
  return { cancelada: ["135", "136", "155"].includes(cStat), cStat, xMotivo: campo(ret, "xMotivo"), nProt: campo(ret, "nProt"), eventoXml: assinado, resposta: x };
}
