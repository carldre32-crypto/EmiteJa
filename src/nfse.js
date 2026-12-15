// NFS-e pelo Sistema Nacional (Emissor Nacional / SEFIN), DPS versão 1.02 (Produção Restrita) ou 1.01 (produção),
// leiaute da NT SE/CGNFS-e 009 (XSD de 20/10/2026): finNFSe obrigatório e xDescServ no fim de cServ.
// Belém: ME/EPP do Simples emitem por aqui desde 01/11/2026 (Res. CGSN 191/2026).
import https from "node:https";
import http from "node:http";
import zlib from "node:zlib";
import { esc, agoraBelem, docId, cnpjValido, docValido, regimeIbsCbs } from "./nfe.js";
import { assinar, caList } from "./sefaz.js";

export const SEFIN = {
  1: "https://sefin.nfse.gov.br/SefinNacional",
  2: "https://sefin.producaorestrita.nfse.gov.br/SefinNacional",
};
const NS = "http://www.sped.fazenda.gov.br/nfse";
const dig = (s) => String(s ?? "").replace(/\D/g, "");
const txt = (s, max) => esc(String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max));
const tag = (n, v) => (v === undefined || v === null || v === "" ? "" : `<${n}>${v}</${n}>`);
const n2 = (v) => Number(v).toFixed(2);
function erro(msg) { return Object.assign(new Error(msg), { usuario: true }); }

export function idDps({ cLocEmi, cnpj, serie, nDPS }) {
  return `DPS${String(cLocEmi).padStart(7, "0")}2${docId(cnpj).padStart(14, "0")}${String(serie).padStart(5, "0")}${String(nDPS).padStart(15, "0")}`;
}

/** emp: config.empresa; d: dados do formulário. Retorna { xml, id, total }. */
// Leiautes da DPS 1.01 em uso: "20261124" (Produção Restrita desde 25/11/2026: indDest direto em infDPS, logo depois de toma)
// e "20261020" (indDest dentro do grupo IBSCBS). A produção pode estar em qualquer um; o servidor troca sozinho se o
// Emissor Nacional recusar por causa do indDest (ver emitirNFSe em server.js).
export const LEIAUTES = ["20261124", "20261020"];
export const leiautePadrao = (tpAmb) => (Number(tpAmb) === 2 ? "20261124" : "20261020");
// Recusa ligada ao grupo de PIS/COFINS (tribFed/piscofins): o servidor reenvia sem o grupo, que é opcional.
export const erroDePisCofins = (msgs) => msgs.some((m) => /piscofins|tpRetPisCofins|tribFed|vBCPisCofins/i.test(m) || (/E07(2\d|3\d)/.test(m) && /PIS|COFINS|CSLL/i.test(m)));
export const erroDeLeiaute = (msgs) => msgs.some((m) => /E1235/.test(m) && /indDest/.test(m));

// Versão do esquema (atributo versao da DPS e do pedido de evento). Desde 07/12/2026 a Produção Restrita está no
// Release 3 da NT 009 e só aceita versao="1.02" (com "1.01" volta E1235 citando TVerNFSe). Na produção, os endpoints
// atuais seguem na 1.01 durante a transição (notícia do Portal NFS-e de 04/12/2026). Se o governo recusar a versão,
// o servidor troca sozinho e guarda a que funcionou (config nfse.versao).
export const VERSOES = ["1.02", "1.01"];
export const versaoPadrao = (tpAmb) => (Number(tpAmb) === 2 ? "1.02" : "1.01");
export const erroDeVersao = (msgs) => msgs.some((m) => /E1235/.test(m) && /TVerNFSe|'versao'|"versao"/.test(m));
export const outraVersao = (v) => VERSOES.find((x) => x !== v);

// Substituição (esquema DPS v1.01, TCSubstituicao): chave da NFS-e substituída, código da justificativa e descrição opcional.
// Ao gerar a NFS-e substituta, o próprio Sistema Nacional registra o evento 105102 (cancelamento por substituição) na original.
export const MOTIVOS_SUBST = { "01": "Desenquadramento de NFS-e do Simples Nacional", "02": "Enquadramento de NFS-e no Simples Nacional",
  "03": "Inclusão retroativa de imunidade/isenção", "04": "Exclusão retroativa de imunidade/isenção",
  "05": "Rejeição da NFS-e pelo tomador ou intermediário responsável pelo recolhimento", "99": "Outros" };
export function montarDps(emp, d, { tpAmb, serie, nDPS, agora = new Date(), leiaute = leiautePadrao(tpAmb), semIm = emp.imNaDps === false, semCTribMun = false, semPisCofins = false, subst = null, versao = versaoPadrao(tpAmb) }) {
  const novo = leiaute !== "20261020";
  const faltas = [];
  if (!cnpjValido(emp.cnpj)) faltas.push("CNPJ da empresa");
  if (!dig(d.cTribNac || emp.cTribNac) || dig(d.cTribNac || emp.cTribNac).length !== 6) faltas.push("código de tributação nacional (6 dígitos)");
  const doc = docId(d.toma?.doc);
  if (doc && !docValido(doc)) faltas.push("CPF ou CNPJ do cliente");
  if (doc && !d.toma?.nome) faltas.push("nome do cliente");
  if (!d.descricao || String(d.descricao).trim().length < 3) faltas.push("descrição do serviço");
  if (!(Number(d.valor) > 0)) faltas.push("valor do serviço");
  if (Number(d.retencao) === 2 && !(Number(d.aliquota ?? emp.aliqIss) > 0)) faltas.push("alíquota do ISS (obrigatória quando o ISS é retido)");
  if (subst) {
    if (!/^[0-9A-Z]{50}$/.test(String(subst.chave || ""))) faltas.push("chave de acesso da NFS-e substituída");
    if (!MOTIVOS_SUBST[subst.cMotivo]) faltas.push("motivo da substituição");
    const xm = String(subst.xMotivo || "").trim();
    if (xm && (xm.length < 15 || xm.length > 255)) faltas.push("descrição do motivo da substituição (15 a 255 caracteres)");
  }
  if (faltas.length) throw erro("Falta preencher: " + faltas.join(", ") + ".");
  if (Number(d.retencao) === 2 && Number(d.aliquota ?? emp.aliqIss) < 1.8) throw erro("Com ISS retido, a alíquota mínima é 1,8% (regra E0621 do Emissor Nacional).");

  const t = agoraBelem(agora);
  const cLocEmi = dig(emp.cMun || "1501402");
  const id = idDps({ cLocEmi, cnpj: emp.cnpj, serie, nDPS });
  const opSimpNac = Number(emp.opSimpNac || ({ 1: 3, 2: 3, 4: 2, 3: 1 })[Number(emp.crt || 1)]);

  // ME/EPP que optou pelo regime regular do IBS/CBS (desde o mês escolhido, inclusive 2026 para teste): regApIBSCBSSN da NT 009. No Simples puro o campo fica de fora.
  const regIbs = opSimpNac === 3 ? regimeIbsCbs(emp, d.competencia || t.data) : null;
  const regTrib = `<regTrib><opSimpNac>${opSimpNac}</opSimpNac>${opSimpNac === 3 ? `<regApTribSN>${Number(emp.regApTribSN || 1)}</regApTribSN>` : ""}${regIbs > 1 ? `<regApIBSCBSSN>${regIbs}</regApIBSCBSSN>` : ""}<regEspTrib>${opSimpNac === 2 || (opSimpNac === 3 && Number(emp.regApTribSN || 1) === 1) ? 0 : Number(emp.regEspTrib || 0)}</regEspTrib></regTrib>`;
  const prest = `<prest><CNPJ>${docId(emp.cnpj)}</CNPJ>${semIm ? "" : tag("IM", dig(emp.im))}${tag("fone", dig(emp.fone))}${tag("email", txt(emp.email, 80))}${regTrib}</prest>`;

  let toma = "";
  if (doc) {
    const e = d.toma;
    const end = dig(e.cMun).length === 7 && e.logradouro
      ? `<end><endNac><cMun>${dig(e.cMun)}</cMun><CEP>${dig(e.cep)}</CEP></endNac>${tag("xLgr", txt(e.logradouro, 255))}${tag("nro", txt(e.numero || "S/N", 60))}${tag("xCpl", txt(e.complemento, 156))}${tag("xBairro", txt(e.bairro, 60))}</end>`
      : "";
    toma = `<toma>${doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`}<xNome>${txt(e.nome, 300)}</xNome>${end}${tag("fone", dig(e.fone))}${tag("email", txt(e.email, 80))}</toma>`;
  }

  const cTribNac = dig(d.cTribNac || emp.cTribNac);
  const cTribMun = semCTribMun ? "" : dig(d.cTribMun || emp.cTribMun);
  const cNBS = dig(d.cNBS || emp.cNBS);
  const serv = `<serv><locPrest><cLocPrestacao>${dig(d.cLocPrestacao || cLocEmi)}</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${cTribNac}</cTribNac>${tag("cTribMun", cTribMun)}${tag("cNBS", cNBS)}<xDescServ>${txt(d.descricao, 2000)}</xDescServ></cServ>` +
    (d.observacoes ? `<infoCompl><xInfComp>${txt(d.observacoes, 2000)}</xInfComp></infoCompl>` : "") + `</serv>`;

  const aliq = d.aliquota ?? emp.aliqIss;
  // Alíquota do ISS na DPS (regras E0625 e afins): não optante usa a do município (não informa); MEI não informa;
  // ME/EPP com ISS apurado pelo Simples (regApTribSN=1) só informa quando o cliente retém o ISS.
  const retido = Number(d.retencao || 1) !== 1;
  const informaAliq = opSimpNac === 3 && (retido || Number(emp.regApTribSN || 1) !== 1);
  const pAliq = informaAliq && Number(aliq) > 0 ? `<pAliq>${n2(aliq)}</pAliq>` : "";
  const tribMun = `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>${Number(d.retencao || 1)}</tpRetISSQN>${pAliq}</tribMun>`;
  let totTrib;
  // Tributos aproximados (Lei 12.741), regras E0710/E0712/E0713: ME/EPP usa pTotTribSN (indTotTrib proibido);
  // MEI usa indTotTrib (pTotTribSN proibido); não optante usa percentuais (indTotTrib e pTotTribSN proibidos).
  if (opSimpNac === 3) totTrib = `<totTrib><pTotTribSN>${n2(Number(emp.pTotTribSN) > 0 ? emp.pTotTribSN : 0)}</pTotTribSN></totTrib>`;
  else if (opSimpNac === 2) totTrib = `<totTrib><indTotTrib>0</indTotTrib></totTrib>`;
  else totTrib = `<totTrib><pTotTrib><pTotTribFed>0.00</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>0.00</pTotTribMun></pTotTrib></totTrib>`;
  // PIS/COFINS/CSLL: optante do Simples (ME/EPP/MEI) não sofre retenção (IN SRF 459/2004) e não tem
  // débito próprio a destacar. Vai explícito "0 - PIS/COFINS/CSLL Não Retidos" com CST 00 (Nenhum), como faz o Emitê.
  // Se o Emissor Nacional recusar o grupo, o servidor reenvia sem ele (semPisCofins).
  const tribFed = !semPisCofins && (opSimpNac === 2 || opSimpNac === 3) ? `<tribFed><piscofins><CST>00</CST><tpRetPisCofins>0</tpRetPisCofins></piscofins></tribFed>` : "";
  const valores = `<valores><vServPrest><vServ>${n2(d.valor)}</vServ></vServPrest><trib>${tribMun}${tribFed}${totTrib}</trib></valores>`;

  // Reforma tributária: grupo IBS/CBS (opcional no leiaute atual). Vai quando a nota copiada tinha ou a empresa configurou.
  const rt = d.ibsCbs || (emp.cstIbsCbs && emp.cClassTrib ? { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp } : null);
  const ibsCbs = rt && dig(rt.cst).length === 3 && dig(rt.cClassTrib).length === 6
    ? `<IBSCBS>${dig(rt.cIndOp).length === 6 ? `<cIndOp>${dig(rt.cIndOp)}</cIndOp>` : ""}${novo ? "" : "<indDest>0</indDest>"}<valores><trib><CST>${dig(rt.cst)}</CST><cClassTrib>${dig(rt.cClassTrib)}</cClassTrib></trib></valores></IBSCBS>`
    : "";

  const substXml = subst ? `<subst><chSubstda>${subst.chave}</chSubstda><cMotivo>${subst.cMotivo}</cMotivo>${tag("xMotivo", txt(subst.xMotivo, 255))}</subst>` : "";
  const xml = `<DPS xmlns="${NS}" versao="${VERSOES.includes(versao) ? versao : versaoPadrao(tpAmb)}"><infDPS Id="${id}"><tpAmb>${tpAmb}</tpAmb><dhEmi>${t.iso}</dhEmi>` +
    `<verAplic>EmiteJa1.0</verAplic><serie>${Number(serie)}</serie><nDPS>${Number(nDPS)}</nDPS><dCompet>${d.competencia || t.data}</dCompet>` +
    `<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>${cLocEmi}</cLocEmi>${substXml}${prest}${toma}${novo ? "<indDest>0</indDest>" : ""}${serv}${valores}${ibsCbs}</infDPS></DPS>`;
  return { xml, id, total: Math.round(Number(d.valor) * 100) / 100, dhEmi: t.iso, leiaute, semIm, versao };
}

export function montarCancelamento({ tpAmb, autor, cnpj, chave, cMotivo, xMotivo, versao = versaoPadrao(tpAmb) }) {
  const doc = docId(autor || cnpj);
  return `<pedRegEvento xmlns="${NS}" versao="${VERSOES.includes(versao) ? versao : versaoPadrao(tpAmb)}"><infPedReg Id="PRE${chave}101101"><tpAmb>${tpAmb}</tpAmb>` +
    `<verAplic>EmiteJa1.0</verAplic><dhEvento>${agoraBelem().iso}</dhEvento>${doc.length === 11 ? `<CPFAutor>${doc}</CPFAutor>` : `<CNPJAutor>${doc}</CNPJAutor>`}<chNFSe>${chave}</chNFSe>` +
    `<e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>${Number(cMotivo || 1)}</cMotivo><xMotivo>${txt(xMotivo, 255)}</xMotivo></e101101></infPedReg></pedRegEvento>`;
}

// O Emissor Nacional exige a declaração UTF-8 no início do XML (erro E1229 sem ela).
const DECL = '<?xml version="1.0" encoding="UTF-8"?>';
export const comDeclaracao = (xml) => DECL + String(xml).replace(/^\uFEFF?<\?xml[^>]*\?>/, "");
export const gz64 = (xml) => zlib.gzipSync(Buffer.from(comDeclaracao(xml), "utf8")).toString("base64");
export const ungz64 = (b64) => zlib.gunzipSync(Buffer.from(b64, "base64")).toString("utf8");

// Emissor Nacional simulado (só testes): ligado pelo servidor na abertura, depois de configSimulado (simulado.js)
// conferir modo de teste, endereço local e pasta temporária. Sem isso, as variáveis de ambiente não fazem nada aqui.
let SIM = null;
export function usarSimulado(cfg) { SIM = cfg && /^http:\/\/127\.0\.0\.1:\d+$/.test(cfg.origin) ? new URL(cfg.origin) : null; }
export const simuladoAtivo = () => !!SIM;
const simulado = () => SIM;
function req(tpAmb, metodo, caminho, corpo, cert) {
  const sim = simulado();
  const u = new URL(sim ? `${sim.origin}/${tpAmb}${caminho}` : SEFIN[tpAmb] + caminho);
  const mod = sim ? http : https;
  const dados = corpo === undefined ? undefined : JSON.stringify(corpo);
  return new Promise((resolve, reject) => {
    const r = mod.request({
      hostname: u.hostname, ...(sim ? { port: u.port } : {}), path: u.pathname + u.search, method: metodo,
      key: cert.keyPem, cert: cert.chainPem || cert.certPem, ca: caList() || undefined,
      headers: { Accept: "application/json", ...(dados ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(dados) } : {}) },
      timeout: 40000,
    }, (res) => {
      let s = ""; res.setEncoding("utf8");
      res.on("data", (c) => (s += c));
      res.on("end", () => { let j = null; try { j = s ? JSON.parse(s) : null; } catch {} resolve({ status: res.statusCode, json: j, texto: s }); });
    });
    r.on("timeout", () => r.destroy(Object.assign(new Error("O Emissor Nacional não respondeu a tempo."), { code: "TIMEOUT" })));
    r.on("error", (e) => {
      e.naoEnviado = ["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"].includes(e.code) || /certificate|CERT_|self.signed|unable to verify/i.test(e.message + (e.code || ""));
      if (/certificate|CERT_|unable to verify/i.test(e.message)) e.message = "Não consegui validar o certificado do site do Emissor Nacional. (" + e.message + ")";
      reject(e);
    });
    r.end(dados);
  });
}

export function errosSefin(j, texto) {
  const lista = (j && (j.erros || j.Erros || j.erro)) || [];
  const arr = Array.isArray(lista) ? lista : [lista];
  const msgs = arr.map((e) => [e.Codigo || e.codigo, e.Descricao || e.descricao, e.Complemento || e.complemento].filter(Boolean).join(" · ")).filter(Boolean);
  if (!msgs.length && j && (j.message || j.mensagem)) msgs.push(j.message || j.mensagem);
  if (!msgs.length && texto) msgs.push(String(texto).slice(0, 300));
  return msgs;
}

export async function emitir(tpAmb, dpsXml, cert) {
  const assinado = comDeclaracao(assinar(dpsXml, "infDPS", cert, "sha256"));
  let r;
  try { r = await req(tpAmb, "POST", "/nfse", { dpsXmlGZipB64: gz64(assinado) }, cert); }
  catch (e) { e.assinado = assinado; throw e; } // quem chama guarda o XML da tentativa mesmo sem resposta
  if ((r.status === 200 || r.status === 201) && r.json && r.json.chaveAcesso) {
    return { autorizada: true, chave: r.json.chaveAcesso, nfseXml: r.json.nfseXmlGZipB64 ? ungz64(r.json.nfseXmlGZipB64) : null, alertas: errosSefin({ erros: r.json.alertas || [] }), assinado };
  }
  // Só é recusa quando o Emissor Nacional responde 4xx com a lista de erros dele. Qualquer outra resposta (502/503,
  // página HTML de proxy, JSON sem chave nem erros, 2xx sem a nota) não diz se a NFS-e foi gerada: resultado
  // indeterminado. Quem chama trata como "sem resposta": a nota fica pendente e precisa ser consultada.
  if (!recusaConfirmada(r)) {
    throw Object.assign(new Error(`O Emissor Nacional respondeu sem resultado confirmado (HTTP ${r.status}${r.json ? "" : ", conteúdo não reconhecido"}). A NFS-e pode ter sido gerada.`),
      { code: "INDETERMINADO", indeterminado: true, http: r.status, assinado });
  }
  return { autorizada: false, status: r.status, erros: errosSefin(r.json, r.texto), assinado };
}

/** Recusa que o Emissor Nacional confirmou: HTTP 4xx com JSON e a lista de erros (erros/Erros/erro) preenchida. */
export function recusaConfirmada(r) {
  if (!r || !(r.status >= 400 && r.status < 500) || !r.json || typeof r.json !== "object") return false;
  const l = r.json.erros || r.json.Erros || r.json.erro;
  const arr = Array.isArray(l) ? l : l ? [l] : [];
  return arr.some((e) => e && (e.Codigo || e.codigo || e.Descricao || e.descricao));
}

/** Procura a NFS-e gerada a partir de uma DPS (para casos sem resposta). */
export async function consultarDps(tpAmb, id, cert) {
  const r = await req(tpAmb, "GET", `/dps/${id}`, undefined, cert);
  if (r.status === 200 && r.json && r.json.chaveAcesso) return { encontrada: true, chave: r.json.chaveAcesso };
  // 404 em JSON é a resposta do Emissor Nacional para "DPS não existe": o número fica livre.
  // 404 sem JSON (página de proxy/rota) não prova nada: a emissão continua pendente.
  if (r.status === 404 && r.json && typeof r.json === "object") return { encontrada: false };
  if (r.status === 404) throw Object.assign(new Error("A consulta da DPS retornou HTTP 404 sem resposta reconhecível do Emissor Nacional. O resultado da emissão continua incerto; tente consultar novamente ou confira no portal oficial."), { indeterminado: true, http: 404 });
  throw new Error("Consulta da DPS falhou: " + errosSefin(r.json, r.texto).join("; "));
}

export async function consultarNfse(tpAmb, chave, cert) {
  const r = await req(tpAmb, "GET", `/nfse/${chave}`, undefined, cert);
  if (r.status === 200 && r.json && r.json.nfseXmlGZipB64) return { nfseXml: ungz64(r.json.nfseXmlGZipB64) };
  throw new Error("Consulta da NFS-e falhou: " + errosSefin(r.json, r.texto).join("; "));
}

// PDF oficial do DANFSe, gerado pelo Ambiente de Dados Nacional (ADN). Pode estar fora do ar: quem chama tem plano B.
export const ADN = { 1: "https://adn.nfse.gov.br", 2: "https://adn.producaorestrita.nfse.gov.br" };
export function baixarDanfse(tpAmb, chave, cert) {
  if (SIM) return Promise.reject(new Error("ADN desligado no modo de teste"));
  const u = new URL(`${ADN[tpAmb]}/danfse/${chave}`);
  return new Promise((resolve, reject) => {
    const r = https.request({ hostname: u.hostname, path: u.pathname, method: "GET", key: cert.keyPem, cert: cert.chainPem || cert.certPem,
      ca: caList() || undefined, headers: { Accept: "application/pdf" }, timeout: 25000 }, (res) => {
      const partes = []; res.on("data", (c) => partes.push(c));
      res.on("end", () => {
        const b = Buffer.concat(partes);
        if (res.statusCode === 200 && b.subarray(0, 4).toString() === "%PDF") resolve(b);
        else reject(new Error(`o ADN respondeu ${res.statusCode}${b.length < 400 ? ": " + b.toString("utf8").replace(/\s+/g, " ").slice(0, 200) : ""}`));
      });
    });
    r.on("timeout", () => r.destroy(new Error("o ADN não respondeu a tempo")));
    r.on("error", reject);
    r.end();
  });
}

// Eventos vinculados à NFS-e (GET /nfse/{chaveAcesso}/eventos, Manual de Contribuintes das APIs do Emissor Público, item 1.5.2).
// A resposta é JSON; os XMLs vêm compactados (GZip + Base64), então procura qualquer campo ...XmlGZipB64 e lê o tipo do evento no XML.
export const TIPOS_EVENTO = { "101101": "cancelamento", "105102": "cancelamento por substituição", "101103": "pedido de análise fiscal para cancelamento",
  "105104": "cancelamento deferido por análise fiscal", "105105": "cancelamento indeferido por análise fiscal", "305101": "cancelamento por ofício",
  "305102": "bloqueio por ofício", "305103": "desbloqueio por ofício", "202201": "confirmação do prestador", "203202": "confirmação do tomador",
  "204203": "confirmação do intermediário", "205204": "confirmação tácita", "202205": "rejeição do prestador", "203206": "rejeição do tomador",
  "204207": "rejeição do intermediário", "205208": "anulação da rejeição" };
export async function consultarEventos(tpAmb, chave, cert) {
  const r = await req(tpAmb, "GET", `/nfse/${chave}/eventos`, undefined, cert);
  if (r.status === 404) return [];
  if (r.status !== 200 || !r.json) throw new Error("Consulta de eventos falhou: " + errosSefin(r.json, r.texto).join("; "));
  const xmls = [];
  const varre = (o) => { if (!o || typeof o !== "object") return; for (const [k, v] of Object.entries(o)) { if (typeof v === "string" && /XmlGZipB64$/i.test(k)) { try { xmls.push(ungz64(v)); } catch {} } else varre(v); } };
  varre(r.json);
  return xmls.map((xml) => {
    const tipo = (xml.match(/<(?:\w+:)?e(\d{6})[\s>]/) || [])[1] || "";
    const seq = (xml.match(/<(?:\w+:)?nSeqEvento>(\d+)</) || [])[1] || "1";
    return { tipo, descricao: TIPOS_EVENTO[tipo] || "evento " + tipo, seq, xml };
  });
}

export async function cancelar(tpAmb, dados, cert) {
  const ev = assinar(montarCancelamento({ tpAmb, ...dados }), "infPedReg", cert, "sha256");
  const r = await req(tpAmb, "POST", `/nfse/${dados.chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: gz64(ev) }, cert);
  if ((r.status === 200 || r.status === 201) && r.json && r.json.eventoXmlGZipB64) return { cancelada: true, eventoXml: ungz64(r.json.eventoXmlGZipB64), versao: dados.versao };
  return { cancelada: false, erros: errosSefin(r.json, r.texto), versao: dados.versao };
}
