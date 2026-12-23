// NFS-e pelo Sistema Nacional (Emissor Nacional / SEFIN), DPS versão 1.02 (Releases 1-3 da NT SE/CGNFS-e 009) nos dois
// ambientes: produção no endereço novo /v2 (o /SefinNacional antigo só aceita a 1.01 velha e será desligado) e
// Produção Restrita, que não tem /v2 e já está na 1.02 desde 07/12/2026 (gov.br, "APIs - Prod. Restrita e Produção").
// Belém: ME/EPP do Simples emitem por aqui desde 01/11/2026 (Res. CGSN 191/2026).
import https from "node:https";
import http from "node:http";
import zlib from "node:zlib";
import { esc, agoraBelem, docId, cnpjValido, docValido } from "./nfe.js";
import { regimeDaEmpresa } from "./regime.js";
import { faltasNfse, pct } from "./faltas.js";
import { assinar, caList } from "./sefaz.js";

export const SEFIN = {
  1: "https://sefin.nfse.gov.br/v2",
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
// Leiaute e versão da DPS: fixos, iguais nos dois ambientes (versão 1.02, XSD de 24/11/2026: indDest em infDPS, logo
// depois de toma). montarDps ainda monta 1.01 e o leiaute de 20/10/2026 só para os testes de esquema; o servidor não
// troca mais de versão sozinho: um E1235 para e mostra o erro.
export const LEIAUTES = ["20261124", "20261020"];
export const leiautePadrao = () => "20261124";
// Recusa ligada ao grupo de PIS/COFINS (tribFed/piscofins): o servidor reenvia sem o grupo, que é opcional.
export const erroDePisCofins = (msgs) => msgs.some((m) => /piscofins|tpRetPisCofins|tribFed|vBCPisCofins/i.test(m) || (/E07(2\d|3\d)/.test(m) && /PIS|COFINS|CSLL/i.test(m)));
export const VERSOES = ["1.02", "1.01"];
export const versaoPadrao = () => "1.02";

// Substituição (esquema DPS v1.01, TCSubstituicao): chave da NFS-e substituída, código da justificativa e descrição opcional.
// Ao gerar a NFS-e substituta, o próprio Sistema Nacional registra o evento 105102 (cancelamento por substituição) na original.
export const MOTIVOS_SUBST = { "01": "Desenquadramento de NFS-e do Simples Nacional", "02": "Enquadramento de NFS-e no Simples Nacional",
  "03": "Inclusão retroativa de imunidade/isenção", "04": "Exclusão retroativa de imunidade/isenção",
  "05": "Rejeição da NFS-e pelo tomador ou intermediário responsável pelo recolhimento", "99": "Outros" };
// Campos do Simples da Release 4 da NT 009 (Anexo VI v1.04.02): regApIBSCBSSN e cAtvSN, obrigatórios para ME/EPP.
// shortcut: desligado porque o XSD oficial com os dois campos ainda não saiu (o de 08/12/2026 recusa ambos); ligar só depois de
// validar a DPS no XSD novo e de conferir nele a posição dos campos e o formato do cAtvSN (aqui 2 dígitos, como na tabela do Anexo VI).
export const RELEASE_4 = false;
const ATIVIDADES_SN = ["07", "08", "09", "10", "11", "12", "13", "14", "90"];
/** cAtvSN da nota (ou da empresa), conferido com as regras do Anexo VI. Nunca é presumido: vazio ou incompatível para a emissão. */
function atividadeSn(emp, d, cTribNac) {
  const c = dig(d.cAtvSN || emp.cAtvSN).padStart(2, "0");
  if (c === "00") throw erro("Falta a atividade do Simples Nacional (cAtvSN) desta empresa ou deste serviço. Confirme com o contador; o EmiteJá não escolhe sozinho.");
  if (!ATIVIDADES_SN.includes(c)) throw erro(`Atividade do Simples Nacional (cAtvSN) "${c}" não existe na tabela da NFS-e (7 a 14 ou 90).`);
  const certas = cTribNac.startsWith("1601") ? ["10"] : cTribNac === "990401" ? ["11"] : /^070[25]/.test(cTribNac) ? ["12", "13"] : null;
  if (certas ? !certas.includes(c) : ["10", "11", "12", "13"].includes(c)) throw erro(`A atividade do Simples Nacional (cAtvSN) ${Number(c)} não combina com o código de tributação nacional ${cTribNac}${certas ? ` (aceita: ${certas.map(Number).join(" ou ")})` : ""}.`);
  return c;
}
export const MARGEM_DHEMI_MS = 5 * 60e3;

export function montarDps(emp, d, { tpAmb, serie, nDPS, agora = new Date(), leiaute = leiautePadrao(tpAmb), semIm = emp.imNaDps === false, semCTribMun = false, semPisCofins = false, subst = null, versao = versaoPadrao(tpAmb), release4 = RELEASE_4 }) {
  const novo = leiaute !== "20261020";
  const faltas = [];
  if (!cnpjValido(emp.cnpj)) faltas.push("CNPJ da empresa");
  if (!dig(d.cTribNac || emp.cTribNac) || dig(d.cTribNac || emp.cTribNac).length !== 6) faltas.push("código de tributação nacional (6 dígitos)");
  const doc = docId(d.toma?.doc);
  if (doc && !docValido(doc)) faltas.push("CPF ou CNPJ do cliente");
  if (doc && !d.toma?.nome) faltas.push("nome do cliente");
  if (!d.descricao || String(d.descricao).trim().length < 3) faltas.push("descrição do serviço");
  if (!(Number(d.valor) > 0)) faltas.push("valor do serviço");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.competencia || ""))) faltas.push("competência");
  if (![1, 2, 3].includes(Number(d.retencao))) faltas.push("se o ISS é retido ou não");
  const comEndereco = dig(d.toma?.cMun).length === 7 && d.toma.logradouro;
  if (doc && comEndereco && !String(d.toma.numero || "").trim()) faltas.push("número do endereço do cliente (se não houver, digite S/N)");
  const aliq = pct(d.aliquota ?? emp.aliqIss);
  if (Number(d.retencao) === 2 && !(aliq > 0)) faltas.push("alíquota do ISS (obrigatória quando o ISS é retido)");
  if (subst) {
    if (!/^[0-9A-Z]{50}$/.test(String(subst.chave || ""))) faltas.push("chave de acesso da NFS-e substituída");
    if (!MOTIVOS_SUBST[subst.cMotivo]) faltas.push("motivo da substituição");
    const xm = String(subst.xMotivo || "").trim();
    if (xm && (xm.length < 15 || xm.length > 255)) faltas.push("descrição do motivo da substituição (15 a 255 caracteres)");
  }
  const cad = faltasNfse(emp, d.competencia);
  if (cad.length) faltas.push(...cad.map((f) => `${f.nome}, em Configuração`));
  if (faltas.length) throw erro("Falta preencher: " + faltas.join("; ") + ".");
  if (Number(d.retencao) === 2 && aliq < 1.8) throw erro("Com ISS retido, a alíquota mínima é 1,8% (regra E0621 do Emissor Nacional).");

  // E0008: o Sistema Nacional recusa dhEmi depois do seu dhProc; um relógio do PC poucos minutos adiantado bastaria.
  // Vai 5 minutos antes, sem voltar para o dia anterior (a competência não pode ser posterior ao dhEmi).
  const t0 = agoraBelem(agora), t5 = agoraBelem(new Date(agora.getTime() - MARGEM_DHEMI_MS));
  const t = t5.data === t0.data ? t5 : { ...t0, iso: `${t0.data}T00:00:00-03:00` };
  const cLocEmi = dig(emp.cMun);
  const id = idDps({ cLocEmi, cnpj: emp.cnpj, serie, nDPS });
  const reg = regimeDaEmpresa(emp, d.competencia), { opSimpNac, regApTribSN } = reg;
  if (reg.pendencia) throw erro(reg.pendencia);

  // regApIBSCBSSN (NT 009): com a Release 4 ligada vai sempre (ME/EPP), inclusive 1 no Simples puro. Desligada, o Simples puro
  // sai sem o campo e o regime regular ou híbrido fica bloqueado nos dois ambientes (o XSD oficial recusa o campo).
  const regIbs = reg.regAp;
  if (!release4 && regIbs > 1) throw erro((reg.excesso && regIbs === 2 ? "Empresa do Simples com excesso de sublimite (IBS fora do DAS)" : "Empresa do Simples no regime regular (ou híbrido) do IBS/CBS") + ": o leiaute 1.02 ainda não tem o campo regApIBSCBSSN. O governo prevê o campo na Release 4 (24/12/2026); até lá, emita pelo portal do Emissor Nacional.");
  const regTrib = `<regTrib><opSimpNac>${opSimpNac}</opSimpNac>${opSimpNac === 3 ? `<regApTribSN>${regApTribSN}</regApTribSN>` : ""}${regIbs > 1 || (release4 && regIbs) ? `<regApIBSCBSSN>${regIbs}</regApIBSCBSSN>` : ""}<regEspTrib>${opSimpNac === 2 || (opSimpNac === 3 && regApTribSN === 1) ? 0 : Number(emp.regEspTrib)}</regEspTrib></regTrib>`;
  const prest = `<prest><CNPJ>${docId(emp.cnpj)}</CNPJ>${semIm ? "" : tag("IM", dig(emp.im))}${tag("fone", dig(emp.fone))}${tag("email", txt(emp.email, 80))}${regTrib}</prest>`;

  let toma = "";
  if (doc) {
    const e = d.toma;
    const end = comEndereco
      ? `<end><endNac><cMun>${dig(e.cMun)}</cMun><CEP>${dig(e.cep)}</CEP></endNac>${tag("xLgr", txt(e.logradouro, 255))}${tag("nro", txt(e.numero, 60))}${tag("xCpl", txt(e.complemento, 156))}${tag("xBairro", txt(e.bairro, 60))}</end>`
      : "";
    toma = `<toma>${doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`}<xNome>${txt(e.nome, 300)}</xNome>${end}${tag("fone", dig(e.fone))}${tag("email", txt(e.email, 80))}</toma>`;
  }

  const cTribNac = dig(d.cTribNac || emp.cTribNac);
  const cTribMun = semCTribMun ? "" : dig(d.cTribMun || emp.cTribMun);
  const cNBS = dig(d.cNBS || emp.cNBS);
  const serv = `<serv><locPrest><cLocPrestacao>${dig(d.cLocPrestacao || cLocEmi)}</cLocPrestacao></locPrest>` +
    `<cServ><cTribNac>${cTribNac}</cTribNac>${tag("cTribMun", cTribMun)}${tag("cNBS", cNBS)}${release4 && opSimpNac === 3 ? `<cAtvSN>${atividadeSn(emp, d, cTribNac)}</cAtvSN>` : ""}<xDescServ>${txt(d.descricao, 2000)}</xDescServ></cServ>` +
    (d.observacoes ? `<infoCompl><xInfComp>${txt(d.observacoes, 2000)}</xInfComp></infoCompl>` : "") + `</serv>`;

  // Alíquota do ISS na DPS (regras E0625 e afins): não optante usa a do município (não informa); MEI não informa;
  // ME/EPP com ISS apurado pelo Simples (regApTribSN=1) só informa quando o cliente retém o ISS.
  const retido = Number(d.retencao) !== 1;
  const informaAliq = opSimpNac === 3 && (retido || regApTribSN !== 1);
  const pAliq = informaAliq && aliq > 0 ? `<pAliq>${n2(aliq)}</pAliq>` : "";
  const tribMun = `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>${Number(d.retencao)}</tpRetISSQN>${pAliq}</tribMun>`;
  let totTrib;
  // Tributos aproximados (Lei 12.741), regras E0710/E0712/E0713: ME/EPP usa pTotTribSN (indTotTrib proibido);
  // MEI usa indTotTrib (pTotTribSN proibido); não optante usa percentuais (indTotTrib e pTotTribSN proibidos).
  if (opSimpNac === 3) totTrib = `<totTrib><pTotTribSN>${n2(pct(emp.pTotTribSN))}</pTotTribSN></totTrib>`;
  else if (opSimpNac === 2) totTrib = `<totTrib><indTotTrib>0</indTotTrib></totTrib>`;
  else totTrib = `<totTrib><pTotTrib>${["Fed", "Est", "Mun"].map((k) => `<pTotTrib${k}>${n2(pct(emp["pTotTrib" + k]))}</pTotTrib${k}>`).join("")}</pTotTrib></totTrib>`;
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
    `<verAplic>EmiteJa1.0</verAplic><serie>${Number(serie)}</serie><nDPS>${Number(nDPS)}</nDPS><dCompet>${d.competencia}</dCompet>` +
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

/** antes(assinado): chamada com o XML assinado antes de ele sair (é onde ele é gravado). Se ela falhar, nada é transmitido. */
export async function emitir(tpAmb, dpsXml, cert, antes) {
  let assinado;
  try { assinado = comDeclaracao(assinar(dpsXml, "infDPS", cert, "sha256")); antes(assinado); }
  catch (e) { throw Object.assign(e, { naoEnviado: true, antesDeEnviar: true }); }
  const r = await req(tpAmb, "POST", "/nfse", { dpsXmlGZipB64: gz64(assinado) }, cert);
  if ((r.status === 200 || r.status === 201) && r.json && r.json.chaveAcesso) {
    return { autorizada: true, chave: r.json.chaveAcesso, nfseXml: r.json.nfseXmlGZipB64 ? ungz64(r.json.nfseXmlGZipB64) : null, alertas: errosSefin({ erros: r.json.alertas || [] }), assinado };
  }
  // Só é recusa quando o Emissor Nacional responde 4xx com a lista de erros dele. Qualquer outra resposta (502/503,
  // página HTML de proxy, JSON sem chave nem erros, 2xx sem a nota) não diz se a NFS-e foi gerada: resultado
  // indeterminado. Quem chama trata como "sem resposta": a nota fica pendente e precisa ser consultada.
  if (!recusaConfirmada(r)) {
    throw Object.assign(new Error(`O Emissor Nacional respondeu sem resultado confirmado (HTTP ${r.status}${r.json ? "" : ", conteúdo não reconhecido"}). A NFS-e pode ter sido gerada.`),
      { code: "INDETERMINADO", indeterminado: true, http: r.status });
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
  // Id só com os 42 números, sem o "DPS": o /v2 exige (E2400) e o antigo também aceita (teste do Carlos, 16/12/2026).
  const r = await req(tpAmb, "GET", `/dps/${String(id).replace(/^DPS/, "")}`, undefined, cert);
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

// Eventos vinculados à NFS-e: GET /nfse/{chave}/eventos/{tipo}/{seq} (Swagger do Sefin). A rota sem tipo não existe
// (HTTP 405). Consulta os tipos que mudam a situação da nota, com sequência 1; 404 em JSON = evento não registrado.
// A resposta traz o XML compactado (GZip + Base64) em eventoXmlGZipB64.
export const TIPOS_EVENTO = { "101101": "cancelamento", "105102": "cancelamento por substituição", "101103": "pedido de análise fiscal para cancelamento",
  "105104": "cancelamento deferido por análise fiscal", "105105": "cancelamento indeferido por análise fiscal", "305101": "cancelamento por ofício",
  "305102": "bloqueio por ofício", "305103": "desbloqueio por ofício", "202201": "confirmação do prestador", "203202": "confirmação do tomador",
  "204203": "confirmação do intermediário", "205204": "confirmação tácita", "202205": "rejeição do prestador", "203206": "rejeição do tomador",
  "204207": "rejeição do intermediário", "205208": "anulação da rejeição" };
export const EVENTOS_DE_SITUACAO = ["101101", "105102", "105104", "305101"];
export async function consultarEventos(tpAmb, chave, cert) {
  const evs = [];
  for (const tipo of EVENTOS_DE_SITUACAO) {
    const r = await req(tpAmb, "GET", `/nfse/${chave}/eventos/${tipo}/1`, undefined, cert);
    if (r.status === 404 && r.json && typeof r.json === "object") continue;
    if (r.status !== 200 || !r.json?.eventoXmlGZipB64) throw new Error(`Consulta do evento ${tipo} falhou (HTTP ${r.status}): ` + errosSefin(r.json, r.texto).join("; "));
    const xml = ungz64(r.json.eventoXmlGZipB64);
    evs.push({ tipo, descricao: TIPOS_EVENTO[tipo], seq: (xml.match(/<(?:\w+:)?nSeqEvento>(\d+)</) || [])[1] || "1", xml });
  }
  return evs;
}

export async function cancelar(tpAmb, dados, cert) {
  const ev = assinar(montarCancelamento({ tpAmb, ...dados }), "infPedReg", cert, "sha256");
  const r = await req(tpAmb, "POST", `/nfse/${dados.chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: gz64(ev) }, cert);
  if ((r.status === 200 || r.status === 201) && r.json && r.json.eventoXmlGZipB64) return { cancelada: true, eventoXml: ungz64(r.json.eventoXmlGZipB64), versao: dados.versao };
  if (!recusaConfirmada(r)) throw Object.assign(new Error(`O Emissor Nacional respondeu sem resultado confirmado (HTTP ${r.status})`), { indeterminado: true, http: r.status });
  return { cancelada: false, erros: errosSefin(r.json, r.texto), versao: dados.versao };
}
