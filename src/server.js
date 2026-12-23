// EmiteJá local: servidor só no próprio computador (127.0.0.1) com a tela no navegador.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import * as sea from "node:sea";
import UI from "../ui/index.html";
import CAS_ICP from "../certs/icp-brasil.pem";
import * as nfse from "./nfse.js";
import { montarNFe, agoraBelem, codigoUF, esc, docId } from "./nfe.js";
import * as sefaz from "./sefaz.js";
import * as senhas from "./senhas.js";
import { danfeHtml } from "./danfe.js";
import { danfseHtml, municipio } from "./danfse.js";
import { visualizarHtml, servicoDaDps } from "./nfse-visualizar.js";
import { CAMPOS_HISTORICO, criarStore, enviandoAgora, ENVIO_MAX_MS, competenciaDe, quem, confirmarCampos } from "./store.js";
import * as registro from "./registro.js";
import { htmlParaPdf } from "./pdf.js";
import { criarZip } from "./zip.js";
import { validarNfse } from "./validar.js";
import * as backup from "./backup.js";
import * as usuarios from "./usuarios.js";
import { lerXmlNota } from "./lote.js";
import { textosPdf, lerDanfse } from "./pdfnota.js";
import * as lc214 from "./lc214.js";
import { conferirNfse as conferirIbsCbs, TRANSICAO } from "./ibscbs.js";
import { previaIbsCbs, classificacaoDaNota, conferirNotaAutorizada } from "./ibscbs-previa.js";
import * as envio from "./envio.js";
import { configSimulado } from "./simulado.js";
import * as cadastro from "./cadastro.js";
import * as copia from "./copia.js";
import { decidirIbsCbs, avisosConfiguracao, chaveConfirmacao, origemDosCampos, origemConformeDps } from "./ibscbs-regra.js";
import { regimeDaEmpresa, faltaIbsCbsNaNfe, avisoIbsCbsNaNfe } from "./regime.js";
import { faltasNfe, textoFaltas } from "./faltas.js";
import { comReducao, declaracaoDe, direitoReducao, limiteDaDeclaracao, montarDeclaracao, requisitosDaNota, requisitosDe, vencimentoDe } from "./beneficio.js";
import { excecaoNbs, montarExcecao, parNbs, recusasDeNbs } from "./excecao-nbs.js";
import { incompatibilidadeNbs } from "./nbs-correlacao.js";

function ehSea() { try { return sea.isSea(); } catch { return false; } }
// Pasta onde fica "dados": a do EmiteJa.exe (versão antiga) ou, aberta pelo EmiteJa.bat, a pasta acima de "programa".
function pastaBase() {
  if (process.env.EMITEJA_BASE) return process.env.EMITEJA_BASE;
  if (ehSea()) return path.dirname(process.execPath);
  const dir = path.dirname(path.resolve(process.argv[1]));
  return path.basename(dir).toLowerCase() === "programa" ? path.dirname(dir) : dir;
}
const BASE = pastaBase();
// Emissor Nacional simulado: só em teste explícito (ver simulado.js). Configuração errada: o programa não abre.
let SIMULADO = null;
try { SIMULADO = configSimulado(process.env, BASE); } catch (e) { console.error(e.message); process.exit(2); }
nfse.usarSimulado(SIMULADO);
if (SIMULADO) console.log(`*** MODO DE TESTE: Emissor Nacional SIMULADO em ${SIMULADO.origin}. Nenhuma nota vai ao governo. ***`);
const store = criarStore(BASE);
registro.iniciar(store.DADOS);
usuarios.iniciar(store.DADOS);
// Raízes da ICP-Brasil embutidas no programa (os sites do governo usam essa cadeia).
const icp = String(CAS_ICP || "").match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
sefaz.carregarCAs(store.caExtraPath, icp);
const TOKEN = crypto.randomBytes(24).toString("hex");
// Certificados abertos ficam só na memória enquanto o programa está aberto, um por empresa.
const certs = new Map();
let cert = null; // certificado da empresa selecionada
let ocupado = 0; // envios em andamento: não deixa trocar de empresa no meio
const trocarCert = () => { cert = certs.get(store.ativa) || null; };
trocarCert();
async function comTrava(fn) { ocupado++; try { return await fn(); } finally { ocupado--; } }
let abrindoSalvas = false;
const arqSenha = (pasta) => path.join(pasta, senhas.nomeArquivo());
// Ao abrir o programa, abre sozinho os certificados cuja senha a pessoa pediu para lembrar.
async function abrirSalvas() {
  if (!senhas.disponivel) return;
  const alvos = store.empresas().map((e) => ({ id: e.id, pasta: store.pastaDe(e.id) }))
    .concat([{ id: null, pasta: PASTA_PROC }])
    .filter((e) => fs.existsSync(arqSenha(e.pasta)) && fs.existsSync(path.join(e.pasta, "certificado.pfx")));
  if (!alvos.length) return;
  abrindoSalvas = true;
  try {
    const ditas = await senhas.decifrar(alvos.map((e) => fs.readFileSync(arqSenha(e.pasta), "utf8")));
    alvos.forEach((e, i) => {
      if (ditas[i] == null) return;
      try {
        const c = sefaz.abrirCertificado(fs.readFileSync(path.join(e.pasta, "certificado.pfx")), ditas[i]);
        if (e.id === null) certProc = c; else certs.set(e.id, c);
      }
      catch { fs.rmSync(arqSenha(e.pasta), { force: true }); } // senha mudou: esquece a antiga
    });
  } catch (e) { console.error("Não consegui abrir as senhas salvas:", e.message); }
  finally { abrindoSalvas = false; trocarCert(); }
}
// Certificado do escritório (procurador): um só, em dados\procurador. Vale para a NFS-e das empresas que
// deram procuração eletrônica ao escritório no Portal de Serviços da Receita (serviço NFS-e). O <prest> da DPS
// continua com o CNPJ da empresa; o Sistema Nacional confere a procuração (sem ela: E0718).
// A NF-e não aceita isso: a assinatura precisa ser de um certificado com a mesma raiz de CNPJ do emitente (rejeição 213).
const PASTA_PROC = path.join(store.DADOS, "procurador");
const pfxProc = path.join(PASTA_PROC, "certificado.pfx");
let certProc = null;
const usaProcurador = () => store.config().nfse?.certificado === "procurador";
const certNfse = () => (usaProcurador() ? certProc : cert);
function exigirCertNfse() {
  if (!usaProcurador()) { exigirCert(); return cert; }
  if (!certProc) throw usuario("Esta empresa emite NFS-e com o certificado do escritório (procuração). Abra o certificado do escritório em Configuração.");
  return certProc;
}
const docCert = (c) => docId(c?.cnpj) || docId(c?.cpf);
const DICA_PROCURACAO = "Dica: o Emissor Nacional não achou procuração válida. A empresa precisa autorizar o escritório no Portal de Serviços da Receita (servicos.receitafederal.gov.br > Controle de Acesso > Nova Autorização, serviço NFS-e) e o escritório precisa aceitar em Recebidas.";
function aposRenomear(r) { if (r && certs.has(r.antes)) { certs.set(r.depois, certs.get(r.antes)); certs.delete(r.antes); } trocarCert(); }

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const ambNome = (t) => (t === 1 ? "produção" : "homologação");

function json(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}
function falha(res, e) {
  if (e && e.usuario) return json(res, 400, { erro: e.message, ...(e.codigo ? { codigo: e.codigo } : {}), ...(e.extra || {}) });
  console.error(e);
  return json(res, 502, { erro: (e && e.message) || "Erro inesperado." });
}
async function corpo(req) {
  let s = "";
  for await (const c of req) { s += c; if (s.length > 15e6) throw Object.assign(new Error("Envio grande demais."), { usuario: true }); }
  return s ? JSON.parse(s) : {};
}
function usuario(msg) { return Object.assign(new Error(msg), { usuario: true }); }
function exigirCert() { if (!cert) throw usuario("Abra o certificado digital antes (tela Configuração)."); }
// Emissão e cancelamento: o certificado precisa estar no prazo de validade. Conferido ao começar e de novo logo antes
// de cada transmissão (o programa pode ficar aberto de um dia para o outro).
function exigirValido(c) { const p = sefaz.problemaValidade(c); if (p) throw Object.assign(usuario(p), { certVencido: true }); return c; }
function tpAmbDe(v) { const t = Number(v); if (t !== 1 && t !== 2) throw usuario("Ambiente inválido."); return t; }

function estado() {
  const cfg = store.config();
  const notas = store.notas();
  return {
    ativa: store.ativa,
    ...(SIMULADO ? { simulado: SIMULADO.origin } : {}),
    empresas: store.empresas().map((e) => ({ ...e, aberto: certs.has(e.id) })),
    certificado: { ...(cert ? { aberto: true, titular: cert.titular, cnpj: cert.cnpj, validade: cert.validade, problema: sefaz.problemaValidade(cert) } : { aberto: false, arquivo: fs.existsSync(store.pfxPath) }),
      lembrada: fs.existsSync(arqSenha(store.atual.pasta)), podeLembrar: senhas.disponivel, abrindoSalvas },
    procurador: { ...(certProc ? { aberto: true, titular: certProc.titular, doc: docCert(certProc), validade: certProc.validade, problema: sefaz.problemaValidade(certProc) } : { aberto: false, arquivo: fs.existsSync(pfxProc) }),
      lembrada: fs.existsSync(arqSenha(PASTA_PROC)) },
    empresa: { ...cfg.empresa, beneficios: cfg.empresa.beneficios.map((d) => ({ ...d, vence: vencimentoDe(d) })) },
    cadastro: cadastro.cadastroParaTela(cfg.empresa),
    avisosConfig: avisosConfiguracao(cfg.empresa),
    avisosNfe: avisosNfe(cfg.empresa),
    avisoNfeFuturo: avisoIbsCbsNaNfe(cfg.empresa, agoraBelem().data),
    municipio: municipio(dig(cfg.empresa.cMun)),
    transicao: TRANSICAO,
    beneficio: beneficioParaTela(cfg.empresa),
    excecaoNbs: excecaoParaTela(cfg.empresa),
    copia: { grupos: copia.GRUPOS_COPIA.map(({ id, nome }) => ({ id, nome })), nunca: copia.NUNCA_COPIADOS },
    nfe: cfg.nfe,
    nfse: cfg.nfse,
    pendentes: notas.filter((n) => n.status === "pendente" && !enviandoAgora(n)).map((n) => n.chave),
    pastaDados: store.DADOS,
    usuario: usuarios.atual(),
  };
}

// O que falta para a NF-e, só para a tela da NF-e (não para a NFS-e nem o resto do programa).
function avisosNfe(emp) {
  const hoje = agoraBelem().data, reg = regimeDaEmpresa(emp, hoje), falta = faltasNfe(emp);
  return [...new Set([reg.pendencia, falta.length ? `Falta preencher para a NF-e: ${textoFaltas(falta)}.` : "", faltaIbsCbsNaNfe(emp, hoje)])].filter(Boolean);
}

// Direito à redução de um cClassTrib (sem código: o da Configuração), para a tela: o que o contador precisa declarar e a declaração atual.
function beneficioParaTela(emp, c = dig(emp.cClassTrib)) {
  const req = requisitosDe(c), hoje = agoraBelem().data, atual = declaracaoDe(emp, c);
  // O motivo de a declaração não valer hoje (vencida, sem requisito novo) aparece mesmo para quem está no DAS.
  const problema = atual ? direitoReducao(emp, c, hoje, { ibsFora: true }).motivo : "";
  return req && { cClassTrib: c, ...req, exige: direitoReducao(emp, c, hoje, regimeDaEmpresa(emp, hoje)).exige, atual: atual && { ...atual, vence: vencimentoDe(atual), problema }, limite: limiteDaDeclaracao(new Date()), erro: emp.beneficiosErro,
    historico: store.historico("beneficio").filter((l) => l.cClassTrib === c).map(({ n, acao, por, em, declaracao }) => ({ n, acao, por, em, declaracao })) };
}

// Exceção de NBS, para a tela: a divergência do cadastro (se houver), as exceções em vigor ou recusadas e o histórico.
function excecaoParaTela(emp) {
  const cTribNac = dig(emp.cTribNac), nbs = dig(emp.cNBS);
  return { cTribNac, nbs, divergencia: incompatibilidadeNbs(nbs, cTribNac), erro: emp.excecoesNbsErro,
    lista: emp.excecoesNbs.map((d) => ({ ...d, problema: excecaoNbs(emp, d.cTribNac, d.nbs).motivo || "" })),
    historico: store.historico("excecaoNbs").map(({ n, acao, por, em, par, declaracao }) => ({ n, acao, por, em, par, declaracao })) };
}

// Reserva o número sob a trava da empresa. Se outra nota da mesma empresa está sendo enviada agora
// (por outra pessoa ou outra aba), espera ela terminar em vez de usar o mesmo número.
async function reservarNumero(tipo, tpAmb, montar) {
  const ate = Date.now() + ENVIO_MAX_MS;
  for (;;) {
    const r = store.reservar(tipo, tpAmb, montar);
    if (r.reg) return r.reg;
    if (Date.now() > ate) throw usuario(`Outra nota desta empresa está sendo enviada (${r.ocupada.enviadoPor || "outro computador"}). Tente de novo em instantes.`);
    await new Promise((ok) => setTimeout(ok, 1500));
  }
}
const resumo = (reg) => ({ empresa: store.ativa, tipo: reg.tipo, tpAmb: reg.tpAmb, serie: reg.serie, numero: reg.numero, chave: reg.chave, ...(reg.nNFSe ? { nNFSe: reg.nNFSe } : {}) });
function anotarResultado(acao, reg) { registro.operacao(acao, { ...resumo(reg), resultado: reg.status, ...(reg.status !== "autorizada" && reg.motivo ? { motivo: String(reg.motivo).slice(0, 500) } : {}) }); }

// Consulta e cancelamento: anota o resultado e, se a comunicação falhar, o erro.
async function comRegistro(acao, b, fn) {
  const antes = store.nota(String(b.chave || ""));
  try {
    const reg = await fn(b);
    registro.operacao(acao, { ...resumo(reg), resultado: reg.status, ...(acao === "cancelar" ? { justificativa: String(b.justificativa || "").slice(0, 255) } : {}) });
    return reg;
  } catch (e) {
    const dados = { ...(antes ? resumo(antes) : { chave: String(b.chave || "") }), resultado: "erro", erro: String(e.message).slice(0, 500) };
    registro.operacao(acao, dados);
    if (!e.usuario) registro.erroComunicacao(antes?.tipo === "nfse" ? "Emissor Nacional" : "SEFAZ", { ...dados, acao });
    throw e;
  }
}

// ---------- NF-e ----------
// O que identifica o conteúdo da NF-e: tudo menos número, código aleatório, chave e hora.
const chaveNfe = (xml) => resumir(xml.replace(/ Id="[^"]*"/, "").replace(/<(cNF|nNF|cDV|dhEmi)>[^<]*<\/\1>/g, ""));
async function emitirNFe(b) {
  exigirCert(); exigirValido(cert);
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Confira o emitente e clique em Emitir de novo.");
  const tpAmb = tpAmbDe(b.tpAmb);
  if (tpAmb === 1 && b.confirmarProducao !== true) throw usuario("Confirme que esta é uma nota real antes de emitir em produção.");
  const cfg = store.config();
  const emp = cfg.empresa;
  if (docId(emp.cnpj).slice(0, 8) !== docId(cert.cnpj).slice(0, 8) && cert.cnpj) {
    throw usuario(`O certificado aberto é do CNPJ ${cert.cnpj}, diferente do CNPJ da empresa (${emp.cnpj}).`);
  }
  const nfe = montarNFe(emp, b.dados, { tpAmb, serie: cfg.nfe.serie[tpAmb], numero: 1 }); // confere os dados antes de reservar número
  const falta = tpAmb === 1 && faltaIbsCbsNaNfe(emp, nfe.dhEmi);
  if (falta) throw usuario("Nenhuma nota foi enviada. " + falta);
  conferirPrevia(b, chaveNfe(nfe.xml));

  // Número já usado/inutilizado exige revisão e consulta. Não repetir a transmissão automaticamente.
  const fim = await emitirNFeUmaVez(b, tpAmb, cfg);
  return fim.reg ?? fim;
}

async function emitirNFeUmaVez(b, tpAmb, cfg) {
  let nfe;
  const reg = await reservarNumero("nfe", tpAmb, (numero, serie, c) => {
    nfe = montarNFe(c.empresa, b.dados, { tpAmb, serie, numero });
    conferirPrevia(b, chaveNfe(nfe.xml)); // a Configuração pode ter mudado em outro computador
    return { chave: nfe.chave, tipo: "nfe", tpAmb, serie, numero, dhEmi: nfe.dhEmi, competencia: nfe.dhEmi.slice(0, 7), cliente: b.dados.dest.nome, total: nfe.total,
      cnpjPrestador: docId(c.empresa.cnpj), docTomador: docId(b.dados.dest?.doc || b.dados.dest?.cnpj || b.dados.dest?.cpf),
      dados: b.dados, ...(b.origem ? { origem: String(b.origem) } : {}) };
  });
  let assinada;
  try { assinada = sefaz.assinar(nfe.xml, "infNFe", cert); }
  catch (e) { Object.assign(reg, { status: "nao_enviada", enviandoDesde: undefined, motivo: "Não consegui assinar: " + e.message }); store.salvarNota(reg); throw e; }
  store.salvarXml(reg, "assinada", assinada);

  const venc = sefaz.problemaValidade(cert);
  if (venc) { Object.assign(reg, { status: "nao_enviada", enviandoDesde: undefined, motivo: `${venc} A nota não foi enviada; o número continua livre.` }); store.salvarNota(reg); anotarResultado("emitir", reg); throw usuario(venc); }
  let r;
  try {
    r = await sefaz.autorizar(tpAmb, assinada, cert);
  } catch (e) {
    registro.erroComunicacao("SEFAZ", { ...resumo(reg), acao: "emitir", erro: e.message, naoEnviado: !!e.naoEnviado });
    if (e.naoEnviado) {
      Object.assign(reg, { status: "nao_enviada", enviandoDesde: undefined, motivo: `Sem conexão com a SEFAZ: ${e.message}. O número continua livre.` });
      store.salvarNota(reg); anotarResultado("emitir", reg);
      return reg;
    }
    reg.enviandoDesde = undefined; store.salvarNota(reg); anotarResultado("emitir", reg);
    return { ...reg, mensagem: `Não tive resposta da SEFAZ (${e.message}). A nota pode ter sido autorizada: use "Consultar" em Notas emitidas.` };
  }
  if (NFE_NUMERO_USADO.includes(r.cStat)) return { reg: pularNumero(reg, `${r.cStat} ${r.xMotivo}`, { reenviar: false }) };
  const fim = registrarResultado(reg, r, cfg);
  anotarResultado("emitir", fim);
  return fim;
}

// Recusas que querem dizer "este número já existe no governo": 539 (duplicidade com outra chave) e 206 (já inutilizado) na NF-e;
// E0014 (série e número da DPS já existem) na NFS-e. O número passa a contar como usado e a nota sai com o seguinte.
const NFE_NUMERO_USADO = ["539", "206"];
const numeroDpsUsado = (erros) => (erros || []).some((m) => /E0014/.test(m));
const dataBr = (iso) => { const d = new Date(iso); return isNaN(d) ? "data desconhecida" : d.toLocaleString("pt-BR", { timeZone: "America/Belem" }); };
// Outra nota do EmiteJá com a mesma série e número (mesma DPS) que chegou a sair para o Emissor Nacional.
// Notas antigas, sem lista de tentativas, contam como enviadas quando não ficaram como "não enviada".
function envioAnteriorDoNumero(reg) {
  for (const n of store.notas()) {
    if (n === reg || n.tipo !== "nfse" || n.tpAmb !== reg.tpAmb || Number(n.serie) !== Number(reg.serie) || Number(n.numero) !== Number(reg.numero)) continue;
    if (n.enviandoDesde === reg.enviandoDesde && n.dhEmi === reg.dhEmi) continue; // o próprio registro desta emissão
    const saiu = (n.tentativas || []).filter((t) => t.resultado && t.resultado !== "nao_enviada");
    if (saiu.length) return { nota: n, em: saiu[saiu.length - 1].em };
    if (!n.tentativas && n.status && !["nao_enviada", "numero_usado"].includes(n.status)) return { nota: n, em: n.dhEmi };
  }
  return null;
}
const MAX_PULOS = 30;
function pularNumero(reg, motivo, { reenviar = true } = {}) {
  Object.assign(reg, { status: "numero_usado", enviandoDesde: undefined, motivo: reenviar
    ? `Número já usado fora do EmiteJá (${motivo}). A nota será reenviada com o número seguinte.`
    : `A SEFAZ informou que o número já foi usado ou inutilizado (${motivo}). Nenhuma nova transmissão foi feita; confira a situação no portal oficial antes de emitir novamente.` });
  store.salvarNota(reg);
  store.avancar(reg.tipo, reg.tpAmb, reg.numero);
  anotarResultado("emitir", reg);
  return reg;
}
function avisarPulados(reg, pulados) {
  const txt = `Os números ${pulados.join(", ")} já tinham sido usados fora do EmiteJá; a nota saiu com o nº ${reg.numero}.`.replace(/^Os números (\d+) já tinham sido usados/, "O número $1 já tinha sido usado");
  reg.mensagem = reg.mensagem ? `${txt} ${reg.mensagem}` : txt;
  reg.pulados = pulados;
}

function avancarNumero(reg) { store.avancar("nfe", reg.tpAmb, reg.numero); }

function registrarResultado(reg, r) {
  reg.enviandoDesde = undefined;
  if (r.autorizada) {
    store.salvarXml(reg, "nfe", r.nfeProc);
    Object.assign(reg, { status: "autorizada", nProt: r.nProt, dhRecbto: r.dhRecbto, cStat: r.cStat, motivo: r.xMotivo });
    avancarNumero(reg);
  } else if (["110", "301", "302", "303", "304", "305", "306"].includes(r.cStat)) {
    Object.assign(reg, { status: "denegada", cStat: r.cStat, motivo: r.xMotivo });
    avancarNumero(reg);
  } else if (["103", "104", "105", "204"].includes(r.cStat)) {
    Object.assign(reg, { status: "pendente", cStat: r.cStat, motivo: r.xMotivo + " O processamento ainda não foi confirmado; use Consultar." });
  } else {
    // Rejeição: o número não é usado e fica livre para a próxima tentativa.
    Object.assign(reg, { status: "rejeitada", cStat: r.cStat, motivo: r.xMotivo });
  }
  store.salvarNota(reg);
  return reg;
}

async function consultarNFe(b) {
  const reg = store.nota(String(b.chave));
  if (reg?.tipo === "nfse") exigirCertNfse(); else exigirCert();
  if (!reg) throw usuario("Nota não encontrada.");
  if (enviandoAgora(reg)) throw usuario(`Esta nota está sendo enviada agora (${reg.enviadoPor || "outro computador"}). Espere o resultado.`);
  if (reg.tipo === "nfse") return consultarNFSe(reg);
  const r = await sefaz.consultar(reg.tpAmb, reg.chave, cert);
  if (["100", "150"].includes(r.cStat) && reg.status !== "autorizada" && reg.status !== "cancelada") {
    const assinada = store.lerXml(reg, "assinada");
    const prot = (r.resposta.match(/<(?:\w+:)?protNFe[\s\S]*?<\/(?:\w+:)?protNFe>/) || [])[0];
    if (assinada && prot) {
      return registrarResultado(reg, { autorizada: true, cStat: r.cStat, xMotivo: r.xMotivo, nProt: r.nProt,
        dhRecbto: sefaz.campo(prot, "dhRecbto"),
        nfeProc: `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">${assinada.replace(/^<\?xml[^>]*>/, "")}${prot.replace(/<(\/?)\w+:protNFe/g, "<$1protNFe")}</nfeProc>` });
    }
  }
  if (["101", "151", "155"].includes(r.cStat)) Object.assign(reg, { status: "cancelada" });
  else if (r.cStat === "217" && reg.status === "pendente") Object.assign(reg, { status: "rejeitada", motivo: "A SEFAZ não recebeu esta nota. O número fica livre." });
  else if (["110", "301", "302"].includes(r.cStat)) { Object.assign(reg, { status: "denegada" }); avancarNumero(reg); }
  Object.assign(reg, { cStat: r.cStat, motivo: r.xMotivo });
  store.salvarNota(reg);
  return reg;
}

async function cancelarNFe(b) {
  const reg = store.nota(String(b.chave));
  if (reg && reg.tipo === "nfse") return cancelarNFSe(reg, b);
  exigirCert(); exigirValido(cert);
  if (!reg || reg.status !== "autorizada") throw usuario("Só dá para cancelar nota autorizada.");
  if (reg.tpAmb === 1 && b.confirmarProducao !== true) throw usuario("Confirme o cancelamento da nota real.");
  const just = String(b.justificativa || "").replace(/\s+/g, " ").trim();
  if (just.length < 15 || just.length > 255) throw usuario("A justificativa precisa ter de 15 a 255 caracteres.");
  const cfg = store.config();
  const r = await sefaz.cancelar(reg.tpAmb, { chave: reg.chave, nProt: reg.nProt, cnpj: docId(cfg.empresa.cnpj), justificativa: esc(just),
    dhEvento: agoraBelem().iso, cOrgao: Number(reg.chave.slice(0, 2)) /* a UF da própria nota */ }, cert);
  if (!r.cancelada) throw usuario(`A SEFAZ recusou o cancelamento: ${r.cStat} ${r.xMotivo}`);
  const ret = (r.resposta.match(/<(?:\w+:)?retEvento[\s\S]*?<\/(?:\w+:)?retEvento>/) || [""])[0].replace(/<(\/?)\w+:/g, "<$1");
  store.salvarXml(reg, "cancelamento", `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">${r.eventoXml}${ret}</procEventoNFe>`);
  Object.assign(reg, { status: "cancelada", motivo: r.xMotivo, protCancelamento: r.nProt });
  store.salvarNota(reg);
  return reg;
}

// ---------- NFS-e (Emissor Nacional) ----------
function avancarDps(reg) { store.avancar("nfse", reg.tpAmb, reg.numero); }

// Confere as alíquotas de IBS/CBS que o Sistema Nacional pôs na NFS-e com as da vigência da competência
// (ver ibscbs.js). Não muda a nota: só guarda um aviso para aparecer na lista de notas.
// Compara o grupo emit da NFS-e autorizada (Cadastro Nacional) com o cadastro da empresa: só gera sugestões, não troca campo.
function sugerirCadastroDaNota(reg, nfseXml) {
  try {
    const dados = cadastro.dadosDoEmit(nfseXml);
    if (!dados) return;
    store.atualizarConfig((c) => { c.empresa.sugestoes = cadastro.sugerirDoEmit(c.empresa, dados, { chave: reg.chave, tpAmb: reg.tpAmb }); });
  } catch { /* sugestão é só informativa: nunca atrapalha a emissão */ }
}
function conferirIbsCbsDaNota(reg, nfseXml, emp = store.config().empresa) {
  try {
    const comp = reg.dados?.competencia || reg.competencia;
    const c = conferirIbsCbs(nfseXml, comp, regimeDaEmpresa(emp, comp).apuracao);
    reg.avisoIbsCbs = c?.transicao ? c.aviso : c && !c.ok ? c.aviso + (c.noDas ? "" : reg.tpAmb === 2 ? " No ambiente de teste o governo pode usar parâmetros de outro ano; em produção isso não deveria acontecer." : " Confira antes de mandar ao cliente.") : undefined;
  } catch { /* conferência é só informativa */ }
}

// Regra E0015 do Emissor Nacional: a competência não pode ser posterior à data de emissão (hoje, em Belém).
function competenciaFutura(d) {
  const c = String(d?.competencia || "").slice(0, 10);
  const hoje = (SIMULADO && process.env.EMITEJA_HOJE) || agoraBelem().data; // EMITEJA_HOJE: só nos testes com o governo simulado
  return c > hoje ? `A competência ${c.split("-").reverse().join("/")} é futura: o governo recusa competência depois da data de emissão (E0015). Envie a partir desse dia ou corrija a competência.` : "";
}

async function emitirNFSe(b) {
  if (b.confirmacao) {
    // Antes de tudo (até do certificado): a confirmação só vale na empresa e na pasta de dados onde nasceu.
    if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Selecione a empresa da nota recusada.");
    const o = store.notas().find((n) => n.confirmacao && n.confirmacao.id === String(b.confirmacao.id || ""));
    if (o) conferirOrigem(o.confirmacao);
  }
  const cert = exigirValido(exigirCertNfse());
  const procuracao = usaProcurador();
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Confira o emitente e clique em Emitir de novo.");
  const tpAmb = tpAmbDe(b.tpAmb);
  if (tpAmb === 1 && b.confirmarProducao !== true) throw usuario("Confirme que esta é uma nota real antes de emitir em produção.");
  const futura = competenciaFutura(b.dados);
  if (futura) throw usuario("Nenhuma nota foi enviada. " + futura);
  const cfg = store.config();
  const emp = cfg.empresa;
  if (!procuracao && cert.cnpj && docId(emp.cnpj).slice(0, 8) !== docId(cert.cnpj).slice(0, 8)) throw usuario(`O certificado aberto é do CNPJ ${cert.cnpj}, diferente do CNPJ da empresa (${emp.cnpj}).`);
  // Reenvio sem o código municipal depois de E0314 em produção: só com o pedido de confirmação daquela nota, pendente,
  // dentro do prazo e com o mesmo conteúdo (a DPS recusada é remontada com os parâmetros guardados e comparada).
  // O pedido fica "reservado" (contra duplo clique); só é gasto quando a transmissão começa.
  let confirmada = null;
  if (b.confirmacao) {
    const id = String(b.confirmacao.id || "");
    const orig = store.notas().find((n) => n.confirmacao && n.confirmacao.id === id);
    if (!orig) throw usuario("Não há confirmação pendente com esse identificador. Emita de novo.");
    if (orig.tpAmb !== tpAmb) throw usuario("A confirmação é de outro ambiente.");
    const ped = orig.confirmacao;
    conferirOrigem(ped, emp);
    const hash = envio.hashConteudoDps(emp, orig.dados, ped.params);
    store.mudarConfirmacao(id, (n, p) => envio.reservarConfirmacao(p, { id, hash, por: `${quem().usuario} em ${quem().computador}` }));
    registro.operacao("confirmar envio sem código municipal", { ...resumo(orig), confirmacao: id });
    confirmada = { id, orig, ped, iniciou: false };
    b = { ...b, dados: { ...orig.dados, competencia: ped.params.dCompet || orig.dados.competencia }, substituir: ped.substituir || undefined };
  }
  try { return await emitirNFSeComOpcoes(b, { cert, procuracao, tpAmb, cfg, emp, confirmada }); }
  catch (e) {
    // Falha antes de a DPS sair (sem certificado, nota pendente, dados inválidos): a confirmação volta a valer.
    if (confirmada && !confirmada.iniciou) store.mudarConfirmacao(confirmada.id, () => envio.liberarConfirmacao(e.message));
    throw e;
  }
}

// Antes de qualquer emissão nova: se há NFS-e com resultado indeterminado (pendente) neste ambiente, consulta o Emissor
// Nacional primeiro. A consulta só lê. Seja qual for o resultado, a emissão pedida NÃO segue: o usuário vê o que
// aconteceu com a nota anterior e decide (evita emitir de novo uma operação que já tinha virado NFS-e).
// Trava da emissão de NFS-e (empresa + ambiente), entre abas e entre computadores (arquivo na pasta da empresa):
// a consulta da nota pendente, a reserva do número e o início do envio são uma operação só. Quem chega depois
// espera. A trava é solta logo depois da reserva: daí em diante a nota "enviando agora" segura as outras.
const TRAVA_EMISSAO_VELHA_MS = 2 * 60 * 1000, TRAVA_EMISSAO_ESPERA_MS = 3 * 60 * 1000;
async function travarEmissao(tpAmb) {
  const f = path.join(store.atual.pasta, `.trava-emissao-nfse-${tpAmb}`);
  const ate = Date.now() + TRAVA_EMISSAO_ESPERA_MS;
  for (;;) {
    try { fs.writeFileSync(f, JSON.stringify({ quem: `${quem().usuario} em ${quem().computador}`, desde: new Date().toISOString() }), { flag: "wx" }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(f).mtimeMs > TRAVA_EMISSAO_VELHA_MS) { fs.rmSync(f, { force: true }); continue; } } catch { continue; }
      if (Date.now() > ate) throw usuario("Outra emissão de NFS-e desta empresa está em andamento (consulta ou envio). Tente de novo em instantes.");
      await new Promise((ok) => setTimeout(ok, 200 + Math.random() * 200));
    }
  }
  let solta = false;
  return () => { if (!solta) { solta = true; fs.rmSync(f, { force: true }); } };
}

async function resolverPendente(tpAmb, pedidoEm) {
  const pend = store.notas().find((n) => n.tipo === "nfse" && n.tpAmb === tpAmb && n.status === "pendente" && !enviandoAgora(n));
  if (!pend) {
    // Enquanto este pedido esperava a trava, outra emissão (ou um "Consultar") resolveu uma nota que estava pendente:
    // este pedido também para, porque foi feito quando aquela nota ainda estava com resultado indeterminado.
    const res = store.notas().find((n) => n.tipo === "nfse" && n.tpAmb === tpAmb && n.resolvidaEm && Date.parse(n.resolvidaEm) >= pedidoEm);
    if (res) throw usuario(`Nenhuma nota nova foi enviada: enquanto este pedido esperava, a NFS-e anterior (DPS nº ${res.numero}) com resultado indeterminado foi consultada e ficou "${res.status}". Confira em Notas emitidas e clique em Emitir de novo se for outra operação.`);
    return;
  }
  const ref = `a NFS-e anterior (DPS nº ${pend.numero}${pend.cliente ? `, ${pend.cliente}` : ""})`;
  let r;
  try { r = await consultarNFSe(pend); registro.operacao("consultar antes de emitir", { ...resumo(r), resultado: r.status }); }
  catch (e) {
    registro.operacao("consultar antes de emitir", { ...resumo(pend), resultado: "erro", erro: String(e.message).slice(0, 500) });
    throw usuario(`Nenhuma nota nova foi enviada: ${ref} está com resultado indeterminado e não consegui consultar o Emissor Nacional agora (${e.message}). Tente "Consultar" nela em Notas emitidas.`);
  }
  if (r.status === "autorizada") throw usuario(`Nenhuma nota nova foi enviada. Consultei ${ref}: ela FOI autorizada${r.nNFSe ? ` (NFS-e nº ${r.nNFSe})` : ""}. Se esta emissão é a mesma operação, ela já está feita. Se é outra, clique em Emitir de novo.`);
  if (r.status === "pendente") throw usuario(`Nenhuma nota nova foi enviada: ${ref} continua com resultado indeterminado. Tente "Consultar" nela mais tarde.`);
  throw usuario(`Nenhuma nota nova foi enviada. Consultei ${ref}: o Emissor Nacional não a recebeu (${r.status}). Confira os dados e clique em Emitir de novo.`);
}

async function emitirNFSeComOpcoes(b, { cert, procuracao, tpAmb, cfg, emp, confirmada }) {
  const pedidoEm = Date.now();
  const soltar = await travarEmissao(tpAmb);
  try { return await emitirNFSeTravado(b, { cert, procuracao, tpAmb, cfg, emp, confirmada, pedidoEm, soltar }); }
  finally { soltar(); }
}

function substituicaoPedida(b, tpAmb) {
  if (!b.substituir) return { subst: null, original: null };
  const original = store.nota(String(b.substituir.chave || ""));
  if (!original || original.tipo !== "nfse") throw usuario("Nota a substituir não encontrada nesta empresa.");
  if (original.status !== "autorizada" || !original.chaveNfse) throw usuario("Só dá para substituir NFS-e autorizada (consulte a situação dela antes).");
  if (original.tpAmb !== tpAmb) throw usuario("A nota substituta precisa ser do mesmo ambiente da original.");
  return { original, subst: { chave: original.chaveNfse, cMotivo: String(b.substituir.cMotivo || ""), xMotivo: String(b.substituir.xMotivo || "").replace(/\s+/g, " ").trim() } };
}

async function emitirNFSeTravado(b, { cert, procuracao, tpAmb, cfg, emp, confirmada, pedidoEm, soltar }) {
  await resolverPendente(tpAmb, pedidoEm);
  // Substituição: só de NFS-e autorizada desta empresa e deste ambiente, com a chave guardada.
  const { subst, original } = substituicaoPedida(b, tpAmb);
  // Cópia de outra nota (origem): competência obrigatória e válida; e não emite de novo, por engano, uma nota que já
  // foi copiada neste ambiente (precisa de confirmação explícita para uma segunda cópia).
  if (b.origem && !confirmada) {
    if (!copia.competenciaValida(b.dados?.competencia)) throw usuario(copia.MSG_COMPETENCIA);
    const ja = (copiasPorOrigem()[String(b.origem)] || []).filter((c) => c.tpAmb === tpAmb);
    if (ja.length && b.confirmarNovaCopia !== true) throw usuario(`Esta nota já foi emitida de novo (${ja.map((c) => c.numero).join(", ")}). Para emitir outra cópia, marque de novo e confirme.`);
  }
  // IBS/CBS pelo cronograma oficial (ibscbs-regra.js): grupo obrigatório ausente, grupo com erro ou obrigatoriedade
  // indeterminada não sai; grupo ausente onde ainda não é obrigatório, ou sem cIndOp, só sai com a confirmação DESTA nota:
  // confirmarSemIbsCbs tem de ser a chave que o servidor deu para exatamente estes dados (mudou algo, a chave muda).
  // Vale para emissão avulsa, cópia e lote (todos chegam aqui). O reenvio confirmado depois de E0314 usa os dados já
  // conferidos na 1ª emissão.
  if (!confirmada) {
    const ib = decidirIbsCbs(emp, b.dados, tpAmb);
    if (ib.situacao === "bloquear") throw usuario("Nenhuma nota foi enviada. " + ib.mensagens.join(" "));
    if (ib.situacao === "confirmar") {
      const chave = chaveConfirmacao(emp, b.dados, tpAmb);
      if (b.confirmarSemIbsCbs !== chave)
        throw Object.assign(usuario(ib.mensagens.join(" ") + (b.confirmarSemIbsCbs ? " A confirmação enviada não vale para estes dados (a nota ou a Configuração mudou depois da confirmação); confirme de novo." : " Para emitir assim, confirme.")),
          { codigo: "confirmar-sem-ibscbs", extra: { confirmacao: chave, pendencias: ib.pendencias } });
      b = { ...b, semIbsCbs: { pendencias: ib.pendencias, confirmadoPor: `${quem().usuario} em ${quem().computador}`, em: new Date().toISOString(), obrigatorioDesde: ib.obrigatorioDesde, regra: ib.regra } };
    }
    if (ib.divergeDaConfiguracao) b = { ...b, classificacaoDaNota: "A classificação IBS/CBS veio da própria nota e é diferente da Configuração atual." };
    if (ib.avisos.length) b = { ...b, avisosIbsCbs: ib.avisos };
    if (ib.excecaoNbs) b = { ...b, excecaoNbs: { ...ib.excecaoNbs, confirmadoPor: b.semIbsCbs.confirmadoPor, confirmadoEm: b.semIbsCbs.em } };
  } else {
    // O pedido confirmado (E0314) repete a nota já conferida, mas a declaração ou a exceção pode ter vencido ou sido revogada depois.
    const ib = decidirIbsCbs(emp, b.dados, tpAmb), o = confirmada.orig;
    if (ib.situacao === "bloquear") throw usuario("Nenhuma nota foi enviada. " + ib.mensagens.join(" "));
    for (const k of ["semIbsCbs", "avisosIbsCbs", "excecaoNbs", "servicoConfirmado", "reducaoAplicada"]) if (o[k]) b[k] = o[k];
  }
  let opc = opcoesDps(emp, subst);
  if (!confirmada) {
    const p = prepararNfse(emp, b.dados, { tpAmb, serie: cfg.nfse.serie[tpAmb], subst });
    conferirPrevia(b, p.chave);
    if (b.confirmarServico !== true) throw erroPrevia("confirmar-servico", `Confirme que o serviço prestado é este: ${p.servico.texto}.`);
    const faltam = p.servico.requisitos.filter((r) => b.requisitosNota?.[r.id] !== true);
    if (faltam.length) throw Object.assign(erroPrevia("confirmar-requisitos", `A redução depende do cliente, do produto ou da operação desta nota. Confirme em cada nota: ${faltam.map((r) => r.texto).join(" ")}`), { extra: { requisitos: p.servico.requisitos } });
    const confirmado = { por: `${quem().usuario} em ${quem().computador}`, em: new Date().toISOString() };
    b = { ...b, servicoConfirmado: { texto: p.servico.texto, ...confirmado },
      ...(p.servico.reducao ? { reducaoAplicada: { reducao: p.previa.classificacao.reducao, ...p.previa.direito.declaracao, confirmadosNaNota: { itens: p.servico.requisitos, ...confirmado } } } : {}) };
  }
  if (confirmada) opc = { ...envio.opcoesConfirmadas(confirmada.ped.params, confirmada.id), subst };
  nfse.montarDps(emp, b.dados, { tpAmb, serie: cfg.nfse.serie[tpAmb], nDPS: 1, ...opc }); // confere os dados antes de reservar número
  // O número da DPS é automático: o próximo livre. Se o Emissor Nacional disser que ele já existe (E0014, DPS feita
  // no portal ou em outro sistema), anota como usado, pula para o seguinte e reenvia sozinho.
  const pulados = [];
  for (let tent = 0; ; tent++) {
    const fim = await emitirNFSeUmaVez(b, { tpAmb, emp, cert, procuracao, subst, original, opc, confirmada, aoReservar: soltar });
    if (fim.pular && tent < MAX_PULOS) { pulados.push(fim.reg.numero); opc = fim.opc; continue; }
    const reg = fim.reg ?? fim;
    if (pulados.length) avisarPulados(reg, pulados);
    // Sem gravar aqui, o pedido fica em "transmissão iniciada", que nunca é reenviado sozinho.
    if (confirmada) try { concluirConfirmacao(confirmada, reg); } catch (e) { registro.operacao("concluir confirmação", { ...resumo(reg), resultado: "erro", erro: e.message }); }
    return comPedidoParaTela(reg);
  }
}

// Depois da tentativa confirmada: com resposta do governo, o pedido é consumido; sem conexão (o governo certamente não
// recebeu), volta a pendente; sem resposta, fica em "transmissão iniciada" e nada é reenviado sozinho.
function concluirConfirmacao(c, reg) {
  if (!c.iniciou) { store.mudarConfirmacao(c.id, () => envio.liberarConfirmacao(reg.motivo || "não transmitida")); return; }
  if (["autorizada", "rejeitada"].includes(reg.status)) store.mudarConfirmacao(c.id, () => envio.consumirConfirmacao({ status: reg.status, nota: reg.chave, nNFSe: reg.nNFSe || null }));
  else if (reg.status === "nao_enviada") store.mudarConfirmacao(c.id, () => ({ ...envio.liberarConfirmacao(reg.motivo), transmissaoIniciadaEm: null }));
}
const comPedidoParaTela = (reg) => (reg && reg.confirmacao ? { ...reg, confirmacao: envio.pedidoParaTela(reg.confirmacao) } : reg);

async function emitirNFSeUmaVez(b, { tpAmb, emp, cert, procuracao, subst, original, opc, confirmada, aoReservar }) {
  let dps;
  const regra = chaveConfirmacao(emp, b.dados, tpAmb);
  const reg = await reservarNumero("nfse", tpAmb, (numero, serie, c) => {
    // Sob a trava da empresa: declaração ou exceção revogada, ou cadastro mudado, enquanto esta nota esperava a vez.
    if (chaveConfirmacao(c.empresa, b.dados, tpAmb) !== regra) throw erroPrevia("previa-mudou", "O cadastro, a declaração de redução ou a exceção de NBS mudou enquanto esta nota era preparada. Revise a nota de novo.");
    dps = nfse.montarDps(emp, b.dados, { tpAmb, serie, nDPS: numero, ...opc });
    return { chave: dps.id, tipo: "nfse", tpAmb, serie, numero, dhEmi: dps.dhEmi, competencia: String(b.dados.competencia || dps.dhEmi).slice(0, 7),
      cliente: b.dados.toma?.nome || "Não identificado", total: dps.total, cnpjPrestador: docId(emp.cnpj), docTomador: docId(b.dados.toma?.doc),
      dados: b.dados, origemFiscal: origemDosCampos(emp, b.dados), ...(procuracao ? { procurador: docCert(cert) } : {}), ...(b.origem ? { origem: String(b.origem) } : {}), ...(original ? { substitui: original.chave, substituiMotivo: subst.cMotivo } : {}),
      ...(SIMULADO ? { simulado: true } : {}), ...(b.semIbsCbs ? { semIbsCbs: b.semIbsCbs } : {}), ...(b.classificacaoDaNota ? { avisoClassificacao: b.classificacaoDaNota } : {}), ...(b.avisosIbsCbs ? { avisosIbsCbs: b.avisosIbsCbs } : {}), ...(b.servicoConfirmado ? { servicoConfirmado: b.servicoConfirmado } : {}), ...(b.reducaoAplicada ? { reducaoAplicada: b.reducaoAplicada } : {}), ...(b.excecaoNbs ? { excecaoNbs: b.excecaoNbs } : {}), ...(confirmada ? { reenvioConfirmado: { de: confirmada.orig.chave, numero: confirmada.orig.numero, confirmacao: confirmada.id } } : {}) };
  });
  aoReservar?.(); // número reservado e nota "enviando agora": a trava da emissão já pode ser solta
  const { serie, numero } = reg;
  // Cada tentativa grava o XML assinado num arquivo novo (o nome leva a hora da reserva e o número da tentativa);
  // o store nunca regrava um arquivo já gravado.
  const marca = new Date().toISOString().replace(/\D/g, "").slice(0, 14), antes = reg.tentativas || [];
  const guardar = (n, xml) => path.basename(store.salvarXml(reg, `dps-tentativa-${marca}-${n}`, xml));
  // Recusas que o próprio EmiteJá sabe corrigir (E0120, E0314 no ambiente de teste,
  // PIS/COFINS): reenvia e registra o campo retirado e o motivo. E0314 em produção: para e pede confirmação.
  const res = await envio.enviarComTentativas({
    opc, tpAmb, emp, dados: b.dados, guardar,
    registrar: (ts) => store.salvarNota(Object.assign(reg, { tentativas: [...antes, ...ts] })),
    montar: (o) => (dps = nfse.montarDps(emp, b.dados, { tpAmb, serie, nDPS: numero, ...o })),
    enviar: (xml, gravarAntes) => {
      const venc = sefaz.problemaValidade(cert);
      if (venc) throw Object.assign(new Error(venc), { naoEnviado: true, certVencido: true });
      return nfse.emitir(tpAmb, xml, cert, (assinado) => {
        gravarAntes(assinado);
        if (confirmada && !confirmada.iniciou) { store.mudarConfirmacao(confirmada.id, () => envio.iniciarTransmissao(reg.chave)); confirmada.iniciou = true; }
      });
    },
  });
  reg.tentativas = [...antes, ...res.tentativas];
  try { return await gravarRespostaNfse(reg, res, { b, tpAmb, emp, procuracao, subst, original }); }
  catch (e) { return respostaNaoGravada(reg, res, e); }
}

// A DPS saiu (ou nem chegou a sair) e o computador não conseguiu gravar o resultado: disco cheio, rede caída, pasta sem acesso.
// O XML transmitido já estava guardado; a nota fica pendente e a consulta traz a resposta do governo. Nada é reenviado.
function respostaNaoGravada(reg, res, e) {
  registro.operacao("gravar resposta do Emissor Nacional", { ...resumo(reg), resultado: "erro", erro: String(e.message).slice(0, 500) });
  if (res.erro?.naoEnviado) throw usuario(`Nenhuma nota foi enviada: ${res.erro.message}. Também não consegui gravar isso na pasta de dados (${e.message}). Confira o disco ou a rede; se a nota aparecer como pendente, use "Consultar".`);
  const r = res.r, oque = r?.autorizada ? `O Emissor Nacional AUTORIZOU a NFS-e (chave ${r.chave})` : r ? `O Emissor Nacional respondeu sem gerar a NFS-e (${r.erros.join(" | ")})` : `Não tive resposta confirmada do Emissor Nacional (${res.erro.message}); a nota pode ter sido gerada`;
  const mensagem = `${oque}, mas não consegui gravar o resultado na pasta de dados (${e.message}). Não emita de novo: confira o disco ou a rede e use "Consultar" nesta nota, em Notas emitidas.`;
  Object.assign(reg, { status: "pendente", enviandoDesde: undefined, indeterminado: true, motivo: `${oque}. O resultado não foi gravado neste computador.`, ...(r?.autorizada ? { chaveNfse: r.chave } : {}) });
  try { store.salvarNota(reg); } catch { /* continua como "enviando" no disco; depois de 3 minutos vira situação incerta */ }
  return { ...reg, mensagem };
}

async function gravarRespostaNfse(reg, res, { b, tpAmb, emp, procuracao, subst, original }) {
  const opc = res.opc;
  const avisos = envio.avisosDeEnvio(reg.tentativas, tpAmb, dig(b.dados.cTribMun || emp.cTribMun));
  reg.avisoEnvio = avisos.length ? avisos.join(" ") : undefined;
  if (res.erro) {
    const e = res.erro;
    registro.erroComunicacao("Emissor Nacional", { ...resumo(reg), acao: "emitir", erro: e.message, naoEnviado: !!e.naoEnviado, tentativas: reg.tentativas.length });
    if (e.naoEnviado) { Object.assign(reg, { status: "nao_enviada", enviandoDesde: undefined, motivo: e.certVencido ? `${e.message} A nota não foi enviada; o número continua livre.` : e.antesDeEnviar ? `Não consegui assinar e gravar a DPS na pasta de dados antes do envio (${e.message}). A nota NÃO foi enviada; o número continua livre.` : `Sem conexão com o Emissor Nacional: ${e.message}. O número continua livre.` }); store.salvarNota(reg); anotarResultado("emitir", reg); return reg; }
    // Resultado indeterminado (sem resposta, 5xx, resposta que não dá para ler): a nota fica pendente, o número fica
    // ocupado e nenhuma NFS-e nova desta empresa e ambiente sai antes de consultar o Emissor Nacional.
    Object.assign(reg, { enviandoDesde: undefined, indeterminado: true,
      motivo: `Resultado indeterminado: ${String(e.message).replace(/[.\s]*$/, ".")} Nada foi reenviado. Use "Consultar" para saber se a NFS-e foi gerada.` });
    store.salvarNota(reg); anotarResultado("emitir", reg);
    return { ...reg, mensagem: `Não tive resposta confirmada do Emissor Nacional (${e.message}). A nota pode ter sido gerada: use "Consultar" em Notas emitidas. Nenhuma outra NFS-e desta empresa sai antes disso.` };
  }
  const r = res.r;
  if (!r.autorizada && numeroDpsUsado(r.erros)) {
    // E0014: a DPS com este número já existe no governo. Se o próprio EmiteJá já transmitiu este número antes, aquele
    // envio pode ter gerado a NFS-e: não pula para o número seguinte. A nota fica pendente (precisa consultar).
    const antes = envioAnteriorDoNumero(reg);
    if (antes) {
      Object.assign(reg, { status: "pendente", enviandoDesde: undefined, indeterminado: true, verificarDps: true,
        motivo: `O Emissor Nacional diz que a DPS nº ${reg.numero} já existe (E0014), e o EmiteJá já tinha enviado este número em ${dataBr(antes.em)}. ` +
          `Aquele envio pode ter gerado uma NFS-e. Nenhuma nota nova foi emitida e o número não foi pulado. Use "Consultar" nesta nota.` });
      store.salvarNota(reg); anotarResultado("emitir", reg);
      return { reg: { ...reg, mensagem: reg.motivo } };
    }
    return { pular: true, opc, reg: pularNumero(reg, r.erros.join(" | ")) };
  }
  store.atualizarConfig((c2) => {
    if (opc.semIm && !(r.erros || []).some((m) => /E0120/.test(m))) c2.empresa.imNaDps = false;
  });
  reg.enviandoDesde = undefined;
  // Definitiva: só a DPS autorizada, igual à transmitida. As recusadas ficam nos arquivos das tentativas.
  if (r.autorizada) store.salvarXml(reg, "dps-autorizada", r.assinado);
  // O registro fica igual à DPS enviada por último (a autorizada), não à primeira tentativa.
  reg.origemFiscal = origemConformeDps(reg.origemFiscal, r.assinado, reg.tentativas);
  if (r.autorizada) {
    if (res.dps?.dhEmi) reg.dhEmi = res.dps.dhEmi;
    if (r.nfseXml) { store.salvarXml(reg, "nfse", r.nfseXml); conferirIbsCbsDaNota(reg, r.nfseXml, emp); sugerirCadastroDaNota(reg, r.nfseXml); }
    const nNFSe = r.nfseXml ? sefaz.campo(r.nfseXml, "nNFSe") : null;
    Object.assign(reg, { status: "autorizada", chaveNfse: r.chave, nNFSe, motivo: r.alertas.length ? "Alertas: " + r.alertas.join("; ") : "NFS-e gerada" });
    avancarDps(reg);
    lembrarTomador(b.dados.toma, reg);
    if (original) {
      // A NFS-e substituta só é gerada se o Sistema Nacional aceitou a substituição (manual da API, POST /nfse).
      // A original passa a "substituída" e o evento 105102 oficial é baixado e guardado junto dela.
      store.salvarNota({ chave: original.chave, status: "substituida", substituidaPor: reg.chave, motivo: `Substituída pela NFS-e ${nNFSe || ""} (${nfse.MOTIVOS_SUBST[subst.cMotivo]}).` });
      registro.operacao("substituir", { ...resumo(original), resultado: "substituida", por: reg.chave });
      try { await guardarEventos(store.nota(original.chave)); } catch (e) { registro.erroComunicacao("Emissor Nacional", { ...resumo(original), acao: "baixar eventos", erro: e.message }); }
    }
  } else {
    Object.assign(reg, { status: "rejeitada", motivo: r.erros.join(" | ") || `Erro HTTP ${r.status}` });
    // A exceção de NBS não vale contra o governo: recusado o NBS, ela é encerrada no histórico e não pode ser refeita com a mesma tabela.
    const recusas = reg.excecaoNbs ? recusasDeNbs(r.erros) : [];
    if (recusas.length) {
      const { confirmadoPor: _c, confirmadoEm: _e, ...exc } = reg.excecaoNbs;
      store.registrarHistorico("excecaoNbs", exc.par, () => ({ ...exc, recusa: { em: new Date().toISOString(), nota: reg.chave, tpAmb: reg.tpAmb, erros: recusas } }), "Emissor Nacional", "recusar");
      reg.motivo += " | A exceção de NBS do contador foi encerrada por causa desta recusa.";
    }
    if (procuracao && r.erros.some((m) => /E0718/.test(m))) reg.motivo += " | " + DICA_PROCURACAO;
    if (res.parar) {
      // E0314 em produção: a nota não é reenviada sem o código municipal sem a confirmação do usuário.
      reg.confirmacao = envio.pedirConfirmacao({ xmlRecusado: res.dps.xml, opc, tpAmb, cTribMun: res.parar.cTribMun, codigo: res.parar.codigo, mensagem: res.parar.mensagem });
      reg.confirmacao.origem = origemDaEmpresa(emp);
      if (subst) reg.confirmacao.substituir = b.substituir;
      reg.motivo += ` | O Emissor Nacional recusou o código municipal ${res.parar.cTribMun}. A nota NÃO foi reenviada: confirme o envio sem o código ou cancele.`;
    }
    if (!r.status || r.status >= 500) registro.erroComunicacao("Emissor Nacional", { ...resumo(reg), acao: "emitir", http: r.status, erro: reg.motivo.slice(0, 500) });
  }
  store.salvarNota(reg);
  anotarResultado("emitir", reg);
  return reg;
}

// O pedido pertence à empresa (id e CNPJ) e à pasta de dados onde nasceu. Outra empresa selecionada, outra pasta ou
// uma nota copiada para outro lugar não usam nem recuperam o pedido.
// A pasta é identificada por um código gravado nela (id-pasta.txt), e não pelo caminho: o mesmo servidor pode aparecer
// como \\servidor\... num computador e Z:\... em outro.
function idPasta() {
  const f = path.join(store.atual.pasta, "id-pasta.txt");
  try { fs.writeFileSync(f, crypto.randomUUID(), { flag: "wx" }); } catch { /* já existe */ }
  return fs.readFileSync(f, "utf8").trim();
}
const origemDaEmpresa = (emp) => ({ empresa: store.ativa, cnpj: docId(emp.cnpj), pasta: idPasta() });
function conferirOrigem(ped, emp = store.config().empresa) {
  const o = ped && ped.origem, aqui = origemDaEmpresa(emp);
  if (!o || o.empresa !== aqui.empresa || o.cnpj !== aqui.cnpj || o.pasta !== aqui.pasta) throw usuario("Esta confirmação é de outra empresa ou de outra pasta de dados. Selecione a empresa da nota recusada.");
}
// Cancelamento do pedido de confirmação do E0314: a emissão para aqui e o histórico fica guardado.
function cancelarConfirmacao(b) {
  const id = String(b.id || "");
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Selecione a empresa da nota recusada.");
  const antes = store.notas().find((x) => x.confirmacao && x.confirmacao.id === id);
  if (antes) conferirOrigem(antes.confirmacao);
  const n = store.mudarConfirmacao(id, (nota, p) => envio.cancelarPedido(p, { id, por: `${quem().usuario} em ${quem().computador}` }),
    { motivoCancelamento: "Emissão interrompida pelo usuário depois da recusa do código municipal (E0314)." });
  registro.operacao("cancelar envio sem código municipal", { ...resumo(n), confirmacao: id });
  return comPedidoParaTela(n);
}
// Recupera o pedido de uma nota recusada (cartão de confirmação depois de fechar ou atualizar a tela), sem gerar DPS nova.
function verConfirmacao(chave, id) {
  const n = store.notas().find((x) => x.confirmacao && (id ? x.confirmacao.id === id : x.chave === chave));
  if (!n) throw usuario("Esta nota não tem confirmação pendente.");
  conferirOrigem(n.confirmacao);
  return comPedidoParaTela(n);
}

// Nota de resultado indeterminado que a consulta achou autorizada. Depois de um E0014, a NFS-e veio de um envio
// anterior do mesmo número: cliente e valor passam a ser os da NFS-e (o XML oficial manda) e fica um aviso.
function recuperadaPelaConsulta(reg, nfseXml) {
  const toma = (String(nfseXml).match(/<toma>[\s\S]*?<\/toma>/) || [""])[0];
  const nome = (toma.match(/<xNome>([^<]*)</) || [])[1];
  const vServ = (String(nfseXml).match(/<vServ>([^<]*)</) || [])[1];
  const aviso = reg.verificarDps
    ? "NFS-e recuperada pela consulta: ela foi gerada por um envio anterior deste mesmo número (E0014). Cliente e valor mostrados são os da NFS-e; confira no DANFSe."
    : "NFS-e recuperada pela consulta depois de um envio sem resposta confirmada. Nada foi reenviado.";
  if (reg.verificarDps) { if (nome) reg.cliente = nome; if (vServ && !isNaN(Number(vServ))) reg.total = Number(vServ); }
  reg.recuperada = { em: new Date().toISOString(), motivo: reg.verificarDps ? "E0014" : "indeterminado" };
  reg.avisoEnvio = [reg.avisoEnvio, aviso].filter(Boolean).join(" ");
  reg.indeterminado = undefined; reg.verificarDps = undefined;
}

// Tentativa que saiu e ficou sem resultado gravado (o programa fechou no meio): a consulta diz o que aconteceu com ela.
const resolverTentativas = (reg, resultado) => reg.tentativas?.map((t) => { const r = t.resultado === "enviando" && resultado(t); return r ? { ...t, resultado: r, resolvidaEm: new Date().toISOString() } : t; });

async function consultarNFSe(reg) {
  const cert = exigirCertNfse();
  const eraPendente = reg.status === "pendente";
  if (!reg.chaveNfse) {
    const c = await nfse.consultarDps(reg.tpAmb, reg.chave, cert);
    if (!c.encontrada) {
      if (reg.status === "pendente") Object.assign(reg, { status: "rejeitada", motivo: "O Emissor Nacional não recebeu esta DPS. O número fica livre.", indeterminado: undefined, verificarDps: undefined, enviandoDesde: undefined, resolvidaEm: new Date().toISOString(), tentativas: resolverTentativas(reg, () => "nao_recebida") });
      store.salvarNota(reg); return reg;
    }
    reg.chaveNfse = c.chave;
  }
  const r = await nfse.consultarNfse(reg.tpAmb, reg.chaveNfse, cert);
  store.salvarXml(reg, "nfse", r.nfseXml);
  if (reg.indeterminado || reg.verificarDps) recuperadaPelaConsulta(reg, r.nfseXml);
  conferirIbsCbsDaNota(reg, r.nfseXml);
  sugerirCadastroDaNota(reg, r.nfseXml);
  if (!["cancelada", "substituida"].includes(reg.status)) Object.assign(reg, { status: "autorizada", enviandoDesde: undefined, nNFSe: sefaz.campo(r.nfseXml, "nNFSe"), motivo: "NFS-e gerada" });
  if (eraPendente) {
    reg.resolvidaEm = new Date().toISOString();
    const d = store.lerDps(reg);
    if (d?.exata) {
      store.salvarXml(reg, "dps-autorizada", d.xml); // qual das transmitidas o governo autorizou
      reg.tentativas = resolverTentativas(reg, (t) => (t.arquivo === d.nome ? "autorizada" : null));
      reg.origemFiscal = origemConformeDps(reg.origemFiscal, d.xml, reg.tentativas);
    }
  }
  avancarDps(reg);
  store.salvarNota(reg);
  // A situação (cancelada, substituída) vem só dos eventos oficiais vinculados à nota.
  try { return await guardarEventos(reg); }
  catch (e) { registro.erroComunicacao("Emissor Nacional", { ...resumo(reg), acao: "baixar eventos", erro: e.message }); return { ...reg, mensagem: "NFS-e consultada, mas não consegui baixar os eventos dela agora: " + e.message }; }
}

// Baixa os eventos oficiais da NFS-e, guarda cada XML junto da nota e ajusta a situação conforme eles.
async function guardarEventos(reg) {
  const evs = await nfse.consultarEventos(reg.tpAmb, reg.chaveNfse, exigirCertNfse());
  for (const e of evs) store.salvarArquivo(reg, `evento-${e.tipo}-${e.seq}.xml`, e.xml);
  const tipos = evs.map((e) => e.tipo);
  const lista = evs.map((e) => ({ tipo: e.tipo, descricao: e.descricao, seq: e.seq, dh: (e.xml.match(/<(?:\w+:)?dhProc>([^<]+)</) || [])[1] || null }));
  const mudou = {};
  if (tipos.includes("105102")) mudou.status = "substituida";
  else if (tipos.some((t) => ["101101", "105104", "305101"].includes(t))) mudou.status = "cancelada";
  if (mudou.status && mudou.status !== reg.status) mudou.motivo = "Situação conforme evento oficial: " + lista.filter((e) => ["105102", "101101", "105104", "305101"].includes(e.tipo)).map((e) => e.descricao).join(", ") + ".";
  Object.assign(reg, { eventos: lista, cancelamentoPendente: undefined, ...mudou });
  store.salvarNota(reg);
  return reg;
}

async function cancelarNFSe(reg, b) {
  const cert = exigirValido(exigirCertNfse());
  if (reg.status !== "autorizada" || !reg.chaveNfse) throw usuario("Só dá para cancelar NFS-e autorizada.");
  if (reg.tpAmb === 1 && b.confirmarProducao !== true) throw usuario("Confirme o cancelamento da nota real.");
  const just = String(b.justificativa || "").replace(/\s+/g, " ").trim();
  if (just.length < 15 || just.length > 255) throw usuario("A justificativa precisa ter de 15 a 255 caracteres.");
  if (reg.cancelamentoPendente) throw usuario(`Já houve um pedido de cancelamento desta nota sem resposta confirmada (${dataBr(reg.cancelamentoPendente.em)}). Use "Consultar" para ver se ele foi registrado antes de pedir de novo.`);
  const dadosCanc = { autor: store.config().empresa.cnpj, chave: reg.chaveNfse, cMotivo: Number(b.motivo || 1), xMotivo: just, versao: nfse.versaoPadrao() };
  // A validade do certificado é conferida de novo logo antes de cada pedido de cancelamento sair.
  // Sem resposta confirmada (sem conexão depois de sair, 5xx, resposta ilegível): o pedido pode ter sido registrado.
  // A nota fica com "cancelamento pendente", nada é reenviado e o próximo passo é consultar os eventos.
  const cancelar = async (d) => {
    exigirValido(cert);
    try { return await nfse.cancelar(reg.tpAmb, d, cert); }
    catch (e) {
      if (e.naoEnviado && !e.indeterminado) throw e;
      reg.cancelamentoPendente = { em: new Date().toISOString(), erro: String(e.message).slice(0, 300) };
      store.salvarNota(reg);
      registro.erroComunicacao("Emissor Nacional", { ...resumo(reg), acao: "cancelar", erro: e.message });
      throw usuario(`Pedido de cancelamento sem resposta confirmada (${e.message}). Ele pode ter sido registrado: nada foi reenviado. Use "Consultar" nesta nota.`);
    }
  };
  let r = await cancelar(dadosCanc);
  // Com procuração, o autor do evento vai primeiro como a empresa. Se o Emissor Nacional recusar (recusa confirmada),
  // tenta uma vez com o CNPJ/CPF do escritório como autor (o manual não diz qual dos dois; um pedido recusado não registra nada).
  if (!r.cancelada && usaProcurador() && docCert(cert)) {
    const r2 = await cancelar({ ...dadosCanc, autor: docCert(cert) });
    if (r2.cancelada) r = r2; else r.erros = [...r.erros, ...r2.erros.map((m) => "(com o escritório como autor) " + m)];
  }
  if (!r.cancelada) throw usuario("O Emissor Nacional recusou o cancelamento: " + r.erros.join(" | ") + (usaProcurador() && r.erros.some((m) => /E0718/.test(m)) ? " | " + DICA_PROCURACAO : ""));
  store.salvarXml(reg, "cancelamento", r.eventoXml);
  Object.assign(reg, { status: "cancelada", motivo: "Cancelada: " + just });
  store.salvarNota(reg);
  try { await guardarEventos(reg); } catch (e) { registro.erroComunicacao("Emissor Nacional", { ...resumo(reg), acao: "baixar eventos", erro: e.message }); }
  return reg;
}

// ---------- Lote (copiar notas de um mês para emitir de novo) ----------
// Dados da nota no formato do formulário: os guardados na emissão ou, nas notas antigas, lidos do XML.
function dadosDaNota(reg) {
  if (reg.dados && reg.recuperada?.motivo !== "E0014") return { dados: reg.dados }; // E0014: a NFS-e é de outro envio do mesmo número
  // A DPS que vale é a que está dentro da NFS-e autorizada; a guardada em disco pode ser a de uma tentativa recusada.
  const nf = reg.tipo === "nfse" && store.lerXml(reg, "nfse");
  const xml = reg.tipo === "nfse" ? (/<(\w+:)?infDPS[\s>]/.test(nf || "") ? nf : store.lerDps(reg)?.xml || nf) : store.lerXml(reg, "nfe") || store.lerXml(reg, "assinada");
  if (!xml) return { erro: "Não achei o XML desta nota na pasta dados." };
  try { const l = lerXmlNota(xml); return { dados: l.dados, aviso: l.aviso }; } catch (e) { return { erro: e.message }; }
}
// Para cada nota de origem, as notas já emitidas a partir dela (evita cobrar duas vezes).
function copiasPorOrigem() {
  const m = {};
  for (const n of store.notas()) if (n.origem && ["autorizada", "pendente"].includes(n.status))
    (m[n.origem] ||= []).push({ tpAmb: n.tpAmb, dhEmi: n.dhEmi, numero: n.tipo === "nfse" ? (n.nNFSe ? "NFS-e " + n.nNFSe : "DPS " + n.numero) : "NF-e " + n.numero });
  return m;
}
function loteOrigem(mes) {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw usuario("Escolha o mês.");
  const ja = copiasPorOrigem();
  return store.notas().filter((n) => n.status === "autorizada" && String(n.dhEmi || "").slice(0, 7) === mes).reverse().map((n) => ({
    chave: n.chave, tipo: n.tipo || "nfe", tpAmb: n.tpAmb, dhEmi: n.dhEmi, cliente: n.cliente, total: n.total,
    numero: n.tipo === "nfse" ? (n.nNFSe ? "NFS-e " + n.nNFSe : "DPS " + n.numero) : "NF-e " + n.numero,
    copias: ja[n.chave] || [], ...dadosDaNota(n),
  }));
}
// Cópia personalizada de NFS-e: monta o formulário da nova nota com os grupos escolhidos. Lê a nota antiga sem alterá-la.
// Itens: { chave } de uma nota desta empresa, ou { dados } de um XML/PDF importado no lote.
// Prévia informativa do IBS/CBS (etapa 6): só leitura. Usa a mesma classificação que a DPS levaria (da nota ou da
// empresa), mas não grava nada, não monta DPS e não transmite. O resultado nunca entra na DPS.
function previaNfse(b) {
  const loja = b.empresa ? store.lojaDe(String(b.empresa)) : store.atual;
  const emp = loja.config().empresa || {};
  const d = b.dados || {};
  const comp = String(d.competencia || ""), reg = regimeDaEmpresa(emp, comp), classificacao = classificacaoDaNota(emp, d);
  // ME/EPP: o regime depende da competência (opção por semestre, sublimite); sem ela, ou com o cadastro incompleto, não se presume.
  const regime = reg.pendencia || (reg.opSimpNac === 3 && !/^\d{4}-\d{2}/.test(comp)) ? null : reg.apuracao;
  const p = previaIbsCbs({ competencia: comp, valor: d.valor, classificacao, nbs: d.cNBS || emp.cNBS, cTribNac: d.cTribNac || emp.cTribNac,
    regime, simples: reg.opSimpNac !== 1, tpAmb: Number(b.tpAmb) || undefined, direito: direitoReducao(emp, classificacao.cClassTrib, comp, reg) });
  const f = p.classificacao.naTabela ? lc214.fundamento(p.classificacao.cClassTrib, { nbs: d.cNBS || emp.cNBS, token: TOKEN }) : null;
  if (f) p.classificacao.url = f.url;
  return p;
}

// Monta a NFS-e UMA vez, do mesmo jeito, para a prévia e para a emissão. A chave resume a DPS inteira (fora número, Id e hora)
// e a conta mostrada na tela: a emissão só segue com a chave da prévia que a pessoa viu (mudou qualquer dado, a chave muda).
const resumir = (xml, ...mais) => crypto.createHash("sha256").update(JSON.stringify([String(xml), ...mais])).digest("hex");
const opcoesDps = (emp, subst) => ({ leiaute: nfse.leiautePadrao(), semIm: emp.imNaDps === false, subst, versao: nfse.versaoPadrao() });
function prepararNfse(emp, dados, { tpAmb, serie, numero = 1, subst }) {
  const dps = nfse.montarDps(emp, dados, { tpAmb, serie, nDPS: numero, ...opcoesDps(emp, subst) });
  const previa = previaNfse({ tpAmb, dados: { ...dados, competencia: dados.competencia || dps.dhEmi.slice(0, 10) } });
  const { url: _u, ...classificacao } = previa.classificacao;
  const chave = resumir(dps.xml.replace(/ Id="[^"]*"/, "").replace(/<dhEmi>[^<]*<\/dhEmi>|<nDPS>[^<]*<\/nDPS>/g, ""), previa.regime, previa.base, previa.aliquotas, previa.valores, classificacao, previa.direito);
  const usaReducao = previa.direito.exige && previa.direito.ok;
  return { dps, previa, chave, servico: { texto: servicoDaDps(dps.xml), reducao: usaReducao, requisitos: usaReducao ? requisitosDaNota(previa.direito.declaracao) : [] } };
}
const erroPrevia = (codigo, texto) => Object.assign(usuario("Nenhuma nota foi enviada. " + texto), { codigo });
function conferirPrevia(b, chave) {
  if (!b.previa) throw erroPrevia("previa-ausente", "Veja a prévia desta nota antes de emitir.");
  if (b.previa !== chave) throw erroPrevia("previa-mudou", "Os dados da nota ou da Configuração mudaram depois da prévia. Clique em \"Revisar e emitir\" de novo para ver a nota atual.");
}

// A nota desenhada antes do envio (teste e produção): a mesma DPS e as mesmas conferências da emissão, sem certificado.
// Só leitura: não reserva número, não grava, não assina e não transmite.
function visualizarNfse(b) {
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
  const tpAmb = tpAmbDe(b.tpAmb), cfg = store.config(), emp = cfg.empresa, dados = b.dados || {};
  const { subst } = substituicaoPedida(b, tpAmb);
  const { serie, numero } = proximoNumero("nfse", tpAmb, cfg);
  const { dps, previa, chave, servico } = prepararNfse(emp, dados, { tpAmb, serie, numero, subst });
  const ib = decidirIbsCbs(emp, dados, tpAmb), futura = competenciaFutura(dados);
  return { html: visualizarHtml(dps.xml, { emp, dados, previa }), previa, chave, servico, situacao: futura ? "bloquear" : ib.situacao, mensagens: [futura, ...(ib.situacao === "ok" ? [] : ib.mensagens)].filter(Boolean),
    avisos: [...ib.avisos, ...previa.pendencias.filter((p) => p.tipo !== "ausente").map((p) => p.texto), ...previa.avisos.filter((a) => a.campo === "ambiente").map((a) => a.texto)] };
}

function visualizarNfe(b) {
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
  const tpAmb = tpAmbDe(b.tpAmb), cfg = store.config();
  const nfe = montarNFe(cfg.empresa, b.dados || {}, { tpAmb, ...proximoNumero("nfe", tpAmb, cfg) });
  const falta = faltaIbsCbsNaNfe(cfg.empresa, nfe.dhEmi), futuro = avisoIbsCbsNaNfe(cfg.empresa, nfe.dhEmi);
  return { html: danfeHtml(nfe.xml, { previa: true }), chave: chaveNfe(nfe.xml), situacao: falta && tpAmb === 1 ? "bloquear" : "ok", mensagens: falta && tpAmb === 1 ? [falta] : [],
    avisos: [...(tpAmb === 2 ? ["No ambiente de teste, a SEFAZ exige esse texto padrão no lugar do nome do cliente.", ...(falta ? ["Em produção esta nota não sai. " + falta] : [])] : []), ...(futuro ? [futuro] : [])] };
}
// O número que a próxima nota deve levar (só para mostrar; quem reserva é store.reservar).
function proximoNumero(tipo, tpAmb, cfg) {
  const serie = cfg[tipo].serie[tpAmb];
  return { serie, numero: Math.max(Number(cfg[tipo].proximo[tpAmb]) || 1, store.minimoLivre(tipo, tpAmb, serie)) };
}

function copiarNfse(b) {
  if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
  const grupos = Array.isArray(b.grupos) ? b.grupos.map(String) : [];
  const competencia = String(b.competencia || "");
  if (!copia.competenciaValida(competencia)) throw usuario(copia.MSG_COMPETENCIA);
  const emp = store.config().empresa, tomadores = store.tomadores(), ja = copiasPorOrigem();
  return (Array.isArray(b.itens) ? b.itens : []).slice(0, 300).map((it) => {
    try {
      let origem;
      if (it && it.chave) {
        const reg = store.nota(String(it.chave));
        if (!reg || reg.tipo !== "nfse") return { erro: "Nota não encontrada nesta empresa." };
        const d = dadosDaNota(reg);
        if (d.erro) return { erro: d.erro };
        origem = d.dados;
      } else if (it && it.dados && typeof it.dados === "object") origem = it.dados;
      else return { erro: "Nada para copiar." };
      const doc = docId(origem.toma?.doc);
      const tomadorCadastro = doc ? tomadores.find((t) => t.doc === doc) || null : null;
      const c = copia.montarCopia(origem, { grupos, competencia, tomadorCadastro, emp });
      // A classificação IBS/CBS da empresa vale para esta nova operação? Só confere e avisa; nada é trocado (quem barra é a emissão).
      const ib = decidirIbsCbs(emp, c.dados, Number(b.tpAmb));
      if (ib.situacao !== "ok") c.avisos.push(...ib.mensagens);
      c.avisos.push(...ib.avisos);
      return { ...c, ibsCbs: { situacao: ib.situacao, obrigatorioDesde: ib.obrigatorioDesde }, jaCopiada: it.chave ? ja[String(it.chave)] || [] : [] };
    } catch (e) { return { erro: e.usuario ? e.message : "Não consegui copiar esta nota (" + e.message + ")." }; }
  });
}
// PDF do DANFSe: com o certificado aberto, baixa o XML oficial pela chave; sem ele, usa o que dá para ler do PDF.
async function lerPdfNota(a) {
  const p = lerDanfse(await textosPdf(Buffer.from(String(a.pdfBase64 || ""), "base64")));
  if (certNfse() && p.chave && (p.tpAmb === 1 || p.tpAmb === 2)) {
    try {
      const r = await nfse.consultarNfse(p.tpAmb, p.chave, certNfse());
      const l = lerXmlNota(r.nfseXml);
      return { ...l, aviso: "Dados conferidos: baixei o XML desta nota no Emissor Nacional pela chave do PDF." };
    } catch (e) { p.revisar.unshift(`não consegui baixar o XML pela chave (${e.message})`); }
  }
  const aviso = "Lido do PDF. Confira cliente, descrição e valores antes de emitir" + (p.revisar.length ? ": atenção a " + p.revisar.join("; ") + "." : ".");
  return { ...p, aviso };
}

async function loteImportar(b) {
  const cnpj = docId(store.config().empresa.cnpj);
  const ja = copiasPorOrigem();
  const lista = (Array.isArray(b.arquivos) ? b.arquivos : []).slice(0, 300);
  const saida = [];
  for (const a of lista) saida.push(await (async () => {
    try {
      const l = a.pdfBase64 ? await lerPdfNota(a) : lerXmlNota(a.xml);
      if (cnpj && l.cnpjEmitente && l.cnpjEmitente !== cnpj) return { arquivo: a.nome, erro: `Este XML é do CNPJ ${l.cnpjEmitente}, não da empresa selecionada.` };
      return { arquivo: a.nome, ...l, numero: (l.tipo === "nfse" ? "NFS-e " : "NF-e ") + (l.numero || "?"), copias: ja[l.chave] || [] };
    } catch (e) { return { arquivo: a.nome, erro: e.usuario ? e.message : "Não consegui ler este arquivo (" + e.message + ")." }; }
  })());
  return saida;
}

async function buscarCep(cep) {
  cep = dig(cep);
  if (cep.length !== 8) throw usuario("CEP inválido.");
  let j;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(8000) });
    j = await r.json();
  } catch { throw usuario("Não consegui buscar o CEP agora. Preencha o endereço e o código IBGE à mão."); }
  if (j.erro) throw usuario("CEP não encontrado.");
  return { logradouro: j.logradouro, bairro: j.bairro, municipio: j.localidade, uf: j.uf, cMun: j.ibge };
}

// Dados públicos do CNPJ (Receita Federal) por serviços gratuitos: CNPJ.ws e, se falhar, BrasilAPI.
async function buscarCnpj(cnpj) {
  cnpj = docId(cnpj);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) throw usuario("CNPJ inválido.");
  const pega = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" } }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  try {
    const j = await pega(`https://publica.cnpj.ws/cnpj/${cnpj}`);
    const e = j.estabelecimento || {};
    const uf = e.estado?.sigla || "";
    const ie = (e.inscricoes_estaduais || []).find((i) => i.ativo && i.estado?.sigla === uf);
    return { razao: j.razao_social || "", fantasia: e.nome_fantasia || "", cep: e.cep || "",
      logradouro: [e.tipo_logradouro, e.logradouro].filter(Boolean).join(" "), numero: e.numero || "", complemento: e.complemento || "",
      bairro: e.bairro || "", municipio: e.cidade?.nome || "", cMun: String(e.cidade?.ibge_id || ""), uf,
      fone: [e.ddd1, e.telefone1].filter(Boolean).join(""), email: e.email || "", ie: ie ? ie.inscricao_estadual : "",
      simples: j.simples?.simples === "Sim", situacao: e.situacao_cadastral || "" };
  } catch {}
  try {
    const j = await pega(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    return { razao: j.razao_social || "", fantasia: j.nome_fantasia || "", cep: j.cep || "",
      logradouro: [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(" "), numero: j.numero || "", complemento: j.complemento || "",
      bairro: j.bairro || "", municipio: j.municipio || "", cMun: String(j.codigo_municipio_ibge || ""), uf: j.uf || "",
      fone: dig(j.ddd_telefone_1), email: j.email || "", ie: "", simples: j.opcao_pelo_simples === true, situacao: j.descricao_situacao_cadastral || "" };
  } catch {}
  throw usuario("Não consegui consultar esse CNPJ agora. Preencha à mão.");
}

// ---------- documentos ----------
// Nome dos arquivos baixados: CNPJ do emitente, número da nota e competência (ex.: 12345678000199_NFSe-15_2026-11).
function lojaPedida(url) { try { return store.lojaDe(String(url.searchParams.get("e") || "")); } catch { return store.atual; } }
function nomeArquivo(reg, loja = store.atual) {
  const n = reg.tipo === "nfse" ? (reg.nNFSe ? `NFSe-${reg.nNFSe}` : `DPS-${reg.numero}`) : `NFe-${reg.numero}`;
  const amb = reg.tpAmb === 1 ? "" : "_TESTE";
  return `${reg.cnpjPrestador || docId(loja.config().empresa.cnpj)}_${n}_${competenciaDe(reg)}${amb}`.replace(/[^0-9A-Za-z_.-]/g, "");
}
// PDF do DANFSe/DANFE: gerado do XML autorizado e guardado junto da nota (refeito se a nota for cancelada depois).
async function pdfDaNota(reg, xml, loja = store.atual) {
  const nome = (reg.tipo === "nfse" ? "danfse" : "danfe") + (reg.status === "cancelada" ? "-cancelada" : reg.status === "substituida" ? "-substituida" : "");
  const salvo = loja.lerPdf(reg, nome);
  if (salvo) return salvo;
  const opts = { cancelada: reg.status === "cancelada", substituida: reg.status === "substituida" };
  const pdf = await htmlParaPdf(reg.tipo === "nfse" ? danfseHtml(xml, opts) : danfeHtml(xml, opts));
  loja.salvarPdf(reg, nome, pdf);
  return pdf;
}

// ---------- clientes (empresas emitentes) e tomadores ----------
// Tomador de NFS-e autorizada: entra no cadastro de tomadores desta empresa. Tomador novo é criado; campo vazio é
// preenchido; campo diferente vira sugestão (nada é trocado sozinho). O próprio CNPJ da empresa nunca entra como tomador.
function lembrarTomador(t, reg) {
  if (!t || !t.doc) return;
  try {
    if (docId(t.doc) === docId(store.config().empresa.cnpj)) return;
    const nota = { chave: reg.chave, nNFSe: reg.nNFSe || null, tpAmb: reg.tpAmb };
    // "Última nota" só anda para a frente: uma nota antiga processada depois não volta a data.
    // O dhEmi da NFS-e vai antes do relógio (E0008); a sugestão compara com a hora real da emissão.
    const em = reg.tipo === "nfse" ? new Date(Date.parse(reg.dhEmi) + nfse.MARGEM_DHEMI_MS).toISOString() : reg.dhEmi;
    store.mudarTomador(t.doc, (atual) => ({ ...cadastro.tomadorDaNota(atual, t, { em, nota }),
      ultimaNota: atual && atual.ultimaNota && cadastro.maisAntiga(reg.dhEmi, atual.ultimaNota) ? atual.ultimaNota : reg.dhEmi }));
  } catch (e) { console.error("Não consegui guardar o tomador:", e.message); }
}
// Resumo de cada empresa emitente na competência pedida (só notas de produção e autorizadas contam como emitidas).
function resumoClientes(comp) {
  return store.empresas().map((e) => {
    const notas = (() => { try { return store.lojaDe(e.id).notas(); } catch { return []; } })().filter((n) => n.tpAmb === 1);
    const daComp = notas.filter((n) => competenciaDe(n) === comp);
    const aut = daComp.filter((n) => n.status === "autorizada");
    const ultima = notas.filter((n) => n.status === "autorizada").map((n) => n.dhEmi).sort().pop() || null;
    return { ...e, aberto: certs.has(e.id), autorizadas: aut.length, valor: Math.round(aut.reduce((s, n) => s + (Number(n.total) || 0), 0) * 100) / 100,
      canceladas: daComp.filter((n) => ["cancelada", "substituida"].includes(n.status)).length, pendentes: daComp.filter((n) => n.status === "pendente").length,
      falhas: daComp.filter((n) => ["rejeitada", "nao_enviada", "denegada", "numero_usado"].includes(n.status)).length, ultimaNota: ultima,
      situacao: aut.length ? "emitida" : e.emiteTodoMes ? "pendente" : "sem previsão" };
  });
}

// ---------- painel ----------
// Só conta como emitida a nota autorizada; rejeitada e não enviada aparecem só em "falhas".
function painel(comp, amb) {
  const todas = todasNotas().filter((n) => String(n.tpAmb) === amb);
  const conta = (l) => {
    const aut = l.filter((n) => n.status === "autorizada");
    return { autorizadas: aut.length, valor: Math.round(aut.reduce((s, n) => s + (Number(n.total) || 0), 0) * 100) / 100,
      canceladas: l.filter((n) => ["cancelada", "substituida"].includes(n.status)).length, pendentes: l.filter((n) => n.status === "pendente").length,
      falhas: l.filter((n) => ["rejeitada", "nao_enviada", "denegada", "numero_usado"].includes(n.status)).length };
  };
  const comps = []; let [a, m] = comp.split("-").map(Number);
  for (let i = 0; i < 6; i++) { comps.unshift(`${a}-${String(m).padStart(2, "0")}`); if (--m === 0) { m = 12; a--; } }
  return {
    competencia: comp, ambiente: Number(amb),
    porCompetencia: conta(todas.filter((n) => n.competencia === comp)),
    noMesDeEmissao: conta(todas.filter((n) => String(n.dhEmi || "").slice(0, 7) === comp)),
    historico: comps.map((c) => ({ competencia: c, ...conta(todas.filter((n) => n.competencia === c)) })),
    clientes: amb === "1" ? resumoClientes(comp) : [],
  };
}
// Fila de trabalho: sinaliza casos para conferência humana; nunca inicia emissão sozinha.
function filaTrabalho(comp, amb) {
  const itens = [];
  const adicionar = (x) => itens.push({ ...x, id: `${x.empresaId || ""}:${x.chave || x.tipo}:${itens.length}` });
  for (const e of store.empresas()) {
    let loja; try { loja = store.lojaDe(e.id); } catch { continue; }
    const notas = loja.notas().filter((n) => Number(n.tpAmb) === Number(amb) && competenciaDe(n) === comp);
    for (const n of notas) {
      const base = { empresaId: e.id, empresa: e.nome, chave: n.chave, cliente: n.cliente || "", competencia: comp };
      if (n.status === "pendente" && !enviandoAgora(n)) adicionar({ ...base, tipo: "incerta", prioridade: 1, titulo: "Confirmar resultado de emissão", detalhe: `${n.tipo === "nfse" ? "NFS-e" : "NF-e"} ${n.numero || n.nNFSe || ""} ainda precisa de consulta oficial.` });
      else if (["rejeitada", "nao_enviada", "denegada"].includes(n.status)) adicionar({ ...base, tipo: "falha", prioridade: 2, titulo: "Revisar emissão com falha", detalhe: `${n.tipo === "nfse" ? "NFS-e" : "NF-e"}: ${n.motivo || n.status}` });
      else if (n.status === "numero_usado") adicionar({ ...base, tipo: "numero_usado", prioridade: 1, titulo: "Conferir número fiscal", detalhe: n.motivo || "A SEFAZ informou que este número já foi usado." });
    }
    if (Number(amb) === 1 && e.emiteTodoMes && !notas.some((n) => n.status === "autorizada")) {
      adicionar({ empresaId: e.id, empresa: e.nome, competencia: comp, tipo: "mensal", prioridade: 3, titulo: "Conferir emissão mensal", detalhe: `Cliente marcado como recorrente sem NFS-e autorizada em ${comp}. Confira se houve serviço antes de emitir.` });
    }
    const c = certs.get(e.id);
    if (c?.validade) {
      const dias = Math.ceil((new Date(c.validade).getTime() - Date.now()) / 86400000);
      if (dias < 0) adicionar({ empresaId: e.id, empresa: e.nome, tipo: "certificado", prioridade: 0, titulo: "Certificado vencido", detalhe: `Validade terminou em ${new Date(c.validade).toLocaleDateString("pt-BR")}. Emissão está bloqueada até abrir um certificado válido.` });
      else if (dias <= 30) adicionar({ empresaId: e.id, empresa: e.nome, tipo: "certificado", prioridade: dias <= 7 ? 1 : 2, titulo: dias <= 7 ? "Certificado vence em breve" : "Planejar renovação do certificado", detalhe: `Validade até ${new Date(c.validade).toLocaleDateString("pt-BR")}${dias === 0 ? " (vence hoje)" : ` (em ${dias} dias)`}.` });
    }
  }
  return itens.sort((a, b) => a.prioridade - b.prioridade || a.empresa.localeCompare(b.empresa, "pt-BR"));
}
// Planilha (CSV com ; para abrir direto no Excel) das notas filtradas.
function csvNotas(q) {
  const cols = [["Empresa", "empresaNome"], ["CNPJ prestador", "cnpjPrestador"], ["Tipo", "tipo"], ["Ambiente", (n) => (n.tpAmb === 1 ? "produção" : "homologação")],
    ["Número NFS-e/NF-e", (n) => n.nNFSe || (n.tipo === "nfe" ? n.numero : "")], ["Número DPS", (n) => (n.tipo === "nfse" ? n.numero : "")], ["Chave de acesso", (n) => n.chaveNfse || (n.tipo === "nfe" ? n.chave : "")],
    ["Emissão", (n) => String(n.dhEmi || "").slice(0, 19).replace("T", " ")], ["Competência", "competencia"], ["Tomador", "cliente"], ["CPF/CNPJ tomador", "docTomador"],
    ["Valor do serviço", (n) => (Number(n.total) || 0).toFixed(2).replace(".", ",")], ["Situação", "status"]];
  const esc = (v) => { v = String(v ?? ""); return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const linhas = buscarNotas(q, Infinity).notas.map((n) => cols.map(([, k]) => esc(typeof k === "function" ? k(n) : n[k])).join(";"));
  return "\uFEFF" + [cols.map(([t]) => t).join(";"), ...linhas].join("\r\n");
}
// ZIP com os XMLs autorizados (e eventos) das notas filtradas, em pastas empresa/competência.
function zipNotas(q) {
  const arqs = [];
  for (const n of buscarNotas(q, Infinity).notas) {
    if (!["autorizada", "cancelada", "substituida"].includes(n.status)) continue;
    const loja = store.lojaDe(n.empresa), reg = loja.nota(n.chave); if (!reg) continue;
    const xml = loja.lerXml(reg, reg.tipo === "nfse" ? "nfse" : "nfe"); if (!xml) continue;
    const nome = nomeArquivo(reg, loja), dir = `${n.cnpjPrestador}/${n.competencia}/`;
    arqs.push({ nome: dir + nome + ".xml", dados: Buffer.from(xml, "utf8") });
    for (const arq of Object.keys(loja.manifesto(reg))) if (/^(cancelamento|evento)|^danfse.*\.pdf$|^danfe.*\.pdf$/.test(arq)) arqs.push({ nome: `${dir}${nome}-${arq}`, dados: loja.lerArquivo(reg, arq) });
  }
  return arqs;
}

// ---------- pesquisa de notas (todas as empresas) ----------
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function linhaNota(n, e) {
  const toma = n.dados?.toma || n.dados?.dest || {};
  return { chave: n.chave, empresa: e.id, empresaNome: e.nome, cnpjPrestador: n.cnpjPrestador || docId(e.cnpj), tipo: n.tipo || "nfe", tpAmb: n.tpAmb,
    numero: n.numero, serie: n.serie, nNFSe: n.nNFSe || null, chaveNfse: n.chaveNfse || null, dhEmi: n.dhEmi, competencia: competenciaDe(n),
    cliente: n.cliente || toma.nome || "", docTomador: n.docTomador || docId(toma.doc || toma.cnpj || toma.cpf), total: n.total, status: n.status,
    motivo: n.motivo, enviandoDesde: n.enviandoDesde, enviadoPor: n.enviadoPor, validacao: n.validacao || null,
    avisoIbsCbs: n.avisoIbsCbs, avisoEnvio: n.avisoEnvio, tentativas: n.tentativas ? n.tentativas.length : undefined,
    confirmacao: n.confirmacao ? { id: n.confirmacao.id, estado: envio.estadoConfirmacao(n.confirmacao) } : undefined };
}
function todasNotas() {
  const out = [];
  for (const e of store.empresas()) { try { for (const n of store.lojaDe(e.id).notas()) out.push(linhaNota(n, e)); } catch {} }
  return out.sort((a, b) => String(b.dhEmi).localeCompare(String(a.dhEmi)));
}
function buscarNotas(q, limite = 500) {
  const texto = semAcento(q.get("q")).trim(), dig = texto.replace(/\D/g, "");
  const f = { comp: q.get("comp") || "", de: q.get("de") || "", ate: q.get("ate") || "", sit: q.get("sit") || "", amb: q.get("amb") || "", emp: q.get("emp") || "", tipo: q.get("tipo") || "" };
  const lista = todasNotas().filter((n) => {
    if (f.emp && n.empresa !== f.emp) return false;
    if (f.amb && String(n.tpAmb) !== f.amb) return false;
    if (f.tipo && n.tipo !== f.tipo) return false;
    if (f.sit && (f.sit === "falha" ? !["rejeitada", "nao_enviada", "denegada", "numero_usado"].includes(n.status) : n.status !== f.sit)) return false;
    if (f.comp && n.competencia !== f.comp) return false;
    const dia = String(n.dhEmi || "").slice(0, 10);
    if (f.de && dia < f.de) return false;
    if (f.ate && dia > f.ate) return false;
    if (texto) {
      const nome = semAcento(n.cliente + " " + n.empresaNome).includes(texto);
      const num = dig && (String(n.nNFSe || "") === dig || String(n.numero) === dig || (dig.length >= 8 && (String(n.docTomador).includes(dig) || String(n.cnpjPrestador).includes(dig))) || (dig.length >= 20 && String(n.chaveNfse || n.chave).includes(dig)));
      if (!nome && !num) return false;
    }
    return true;
  });
  return { total: lista.length, notas: lista.slice(0, limite) };
}

// ---------- servidor ----------
const server = http.createServer(async (req, res) => {
  try {
    // Só aceita pedidos feitos para este computador (protege contra sites maliciosos).
    const host = String(req.headers.host || "").replace(/:\d+$/, "");
    if (host !== "127.0.0.1" && host !== "localhost") { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" });
      // A tela usa a mesma função de regime do servidor (regime.js). Função no replace: o código não pode ser lido como padrão ($&).
      return res.end(UI.replace("/*REGIME_DA_EMPRESA*/", () => `const regimeDaEmpresa = (${regimeDaEmpresa.toString()});`));
    }
    const tokenOk = req.headers["x-emiteja-token"] === TOKEN || url.searchParams.get("t") === TOKEN;
    if (!tokenOk) { res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Abra o EmiteJá pelo atalho de novo."); }

    if (req.method === "GET" && url.pathname.startsWith("/danfe/")) {
      const loja = lojaPedida(url);
      const reg = loja.nota(url.pathname.slice(7));
      const xml = reg && loja.lerXml(reg, reg.tipo === "nfse" ? "nfse" : "nfe");
      if (!xml) { res.writeHead(404); return res.end("Documento indisponível."); }
      const opts = { cancelada: reg.status === "cancelada", substituida: reg.status === "substituida" };
      // NFS-e: desde 03/08/2026 (NT 008/2026) o governo não gera mais o PDF; o EmiteJá monta o DANFSe v2.0 a partir do XML autorizado.
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(reg.tipo === "nfse" ? danfseHtml(xml, opts) : danfeHtml(xml, opts));
    }
    // Conferência IBS/CBS de uma NFS-e autorizada (tela Notas): prévia refeita com o que foi enviado na DPS, lado a lado
    // com o que o Sistema Nacional calculou. Só lê o XML guardado; não grava nada na nota.
    if (req.method === "GET" && url.pathname === "/api/nfse/conferir-ibscbs") {
      const loja = lojaPedida(url);
      const reg = loja.nota(String(url.searchParams.get("chave") || ""));
      const xml = reg && reg.tipo === "nfse" && loja.lerXml(reg, "nfse");
      if (!xml) return json(res, 404, { erro: "Esta nota não tem XML autorizado de NFS-e." });
      return json(res, 200, { numero: reg.nNFSe || reg.numero, tpAmb: reg.tpAmb, ...conferirNotaAutorizada(xml) });
    }
    if (req.method === "GET" && /^\/(pdf|zip)\//.test(url.pathname)) {
      const [, tipo, chave] = url.pathname.split("/");
      const loja = lojaPedida(url);
      const reg = loja.nota(decodeURIComponent(chave || ""));
      const suf = reg && reg.tipo === "nfse" ? "nfse" : "nfe";
      const xml = reg && loja.lerXml(reg, suf);
      if (!xml) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Documento indisponível: a nota não tem XML autorizado."); }
      const pdf = await pdfDaNota(reg, xml, loja);
      const nome = nomeArquivo(reg, loja);
      if (tipo === "pdf") {
        res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": `${url.searchParams.has("baixar") ? "attachment" : "inline"}; filename="${nome}.pdf"` });
        return res.end(pdf);
      }
      const arqs = [{ nome: `${nome}.xml`, dados: Buffer.from(xml, "utf8") }, { nome: `${nome}.pdf`, dados: pdf }];
      for (const [arq] of Object.entries(loja.manifesto(reg))) if (/^(cancelamento|evento)/.test(arq)) arqs.push({ nome: `${nome}-${arq}`, dados: loja.lerArquivo(reg, arq) });
      registro.operacao("baixar zip", resumo(reg));
      res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${nome}.zip"` });
      return res.end(criarZip(arqs));
    }
    if (req.method === "GET" && url.pathname.startsWith("/xml/")) {
      const loja = lojaPedida(url);
      const reg = loja.nota(url.pathname.slice(5));
      const suf = reg && reg.tipo === "nfse" ? "nfse" : "nfe";
      const xml = reg && loja.lerXml(reg, suf);
      if (!xml) { res.writeHead(404); return res.end("XML indisponível."); }
      res.writeHead(200, { "Content-Type": "application/xml", "Content-Disposition": `attachment; filename="${nomeArquivo(reg, loja)}.xml"` });
      return res.end(xml);
    }
    if (req.method === "GET" && url.pathname === "/api/estado") return json(res, 200, estado());
    if (req.method === "GET" && url.pathname === "/api/notas") return json(res, 200, store.notas());
    if (req.method === "GET" && url.pathname === "/api/notas/busca") return json(res, 200, buscarNotas(url.searchParams));
    if (req.method === "GET" && url.pathname === "/api/tomadores") return json(res, 200, store.tomadores());
    if (req.method === "GET" && url.pathname === "/api/nfse/confirmacao") return json(res, 200, verConfirmacao(String(url.searchParams.get("chave") || ""), String(url.searchParams.get("id") || "")));
    if (req.method === "GET" && url.pathname === "/api/painel") {
      const comp = /^\d{4}-\d{2}$/.test(url.searchParams.get("comp") || "") ? url.searchParams.get("comp") : agoraBelem().iso.slice(0, 7);
      return json(res, 200, painel(comp, url.searchParams.get("amb") === "2" ? "2" : "1"));
    }
    if (req.method === "GET" && url.pathname === "/api/fila") {
      const comp = /^\d{4}-\d{2}$/.test(url.searchParams.get("comp") || "") ? url.searchParams.get("comp") : agoraBelem().iso.slice(0, 7);
      return json(res, 200, filaTrabalho(comp, url.searchParams.get("amb") === "2" ? "2" : "1"));
    }
    if (req.method === "GET" && url.pathname === "/relatorio/notas.csv") {
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="notas-${agoraBelem().iso.slice(0, 10)}.csv"` });
      return res.end(csvNotas(url.searchParams));
    }
    if (req.method === "GET" && url.pathname === "/relatorio/notas.zip") {
      const arqs = zipNotas(url.searchParams);
      if (!arqs.length) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Nenhuma nota autorizada com esses filtros."); }
      registro.operacao("baixar zip de notas", { filtros: Object.fromEntries(url.searchParams), arquivos: arqs.length });
      res.writeHead(200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="notas-${agoraBelem().iso.slice(0, 10)}.zip"` });
      return res.end(criarZip(arqs));
    }
    if (req.method === "GET" && url.pathname === "/api/clientes") {
      const comp = /^\d{4}-\d{2}$/.test(url.searchParams.get("comp") || "") ? url.searchParams.get("comp") : agoraBelem().iso.slice(0, 7);
      return json(res, 200, { competencia: comp, clientes: resumoClientes(comp) });
    }
    if (req.method === "GET" && url.pathname === "/api/registros") return json(res, 200, registro.ler(String(url.searchParams.get("tipo") || "operacoes"), String(url.searchParams.get("mes") || new Date().toISOString().slice(0, 7))));
    if (req.method === "GET" && url.pathname === "/api/lote/origem") return json(res, 200, loteOrigem(String(url.searchParams.get("mes") || "")));
    if (req.method === "GET" && url.pathname.startsWith("/api/cep/")) return json(res, 200, await buscarCep(url.pathname.slice(9)));
    if (req.method === "GET" && url.pathname.startsWith("/api/cnpj/")) return json(res, 200, await buscarCnpj(url.pathname.slice(10)));

    // Base legal (LC 214/2025): fundamento de um cClassTrib, pesquisa e o PDF da lei com o trecho grifado. Tudo offline.
    if (req.method === "GET" && url.pathname === "/api/lc214/fundamento") {
      const q = url.searchParams, nbs = q.get("nbs") || "", cTribNac = dig(q.get("serv"));
      if (!q.get("c") && nbs) return json(res, 200, { nbs, possiveis: lc214.possiveisPorNbs(nbs, { token: TOKEN, cTribNac }) || [] });
      const f = lc214.fundamento(q.get("c"), { nbs, token: TOKEN });
      if (!f) return json(res, 404, { erro: `cClassTrib ${q.get("c") || "(vazio)"} não existe na tabela oficial.` });
      return json(res, 200, { ...f, possiveis: nbs ? lc214.possiveisPorNbs(nbs, { token: TOKEN, cTribNac }) : undefined });
    }
    if (req.method === "GET" && url.pathname === "/api/lc214/pesquisa") {
      const q = url.searchParams;
      return json(res, 200, { fonte: lc214.FONTE, itens: lc214.pesquisar(q.get("q") || "", { token: TOKEN, soNfse: q.get("nfse") === "1" }) || [] });
    }
    if (req.method === "GET" && url.pathname === "/api/lc214/reducoes") {
      const emp = store.config().empresa, doNbs = (lc214.possiveisPorNbs(emp.cNBS, { cTribNac: dig(emp.cTribNac) }) || []).map((f) => f.cClassTrib);
      return json(res, 200, { itens: comReducao().map((c) => ({ ...lc214.fundamento(c, { token: TOKEN }), doNbs: doNbs.includes(c) })) });
    }
    if (req.method === "GET" && url.pathname === "/api/empresa/beneficio") return json(res, 200, { beneficio: beneficioParaTela(store.config().empresa, dig(url.searchParams.get("c"))) });
    if (req.method === "GET" && url.pathname === "/api/lc214/trechos") return json(res, 200, lc214.trechos({ token: TOKEN }));
    if (req.method === "GET" && url.pathname === "/api/lc214/pdf") {
      const q = url.searchParams;
      const { pdf, pagina } = await lc214.pdfGrifado({ c: q.get("c"), nbs: q.get("nbs"), art: q.get("art"), anexo: q.get("anexo"), item: q.get("item"), trecho: q.get("trecho") });
      const nome = q.get("c") ? `LC214-cClassTrib-${q.get("c")}` : q.get("art") ? `LC214-art-${q.get("art")}` : q.get("trecho") ? `LC214-${q.get("trecho")}` : "LC214-2025";
      res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nome.replace(/[^\w-]/g, "")}.pdf"`, "X-Pagina": String(pagina) });
      return res.end(Buffer.from(pdf));
    }
    if (req.method === "GET" && url.pathname === "/api/usuarios") return json(res, 200, { atual: usuarios.atual(), lista: usuarios.lista() });
    if (req.method === "GET" && url.pathname === "/api/backup") return json(res, 200, backup.config(store.DADOS));
    if (req.method === "GET" && url.pathname === "/api/registros/ver") {
      usuarios.exigir("administrador");
      return json(res, 200, registro.ler(String(url.searchParams.get("tipo") || "operacoes"), String(url.searchParams.get("mes") || new Date().toISOString().slice(0, 7))).slice(0, 500));
    }

    if (req.method === "POST") {
      const b = await corpo(req);
      // Perfis: administrador (cadastros, certificados novos, usuários, backup), emissor (emitir, cancelar, consultar), consulta (ver e baixar).
      const PERM = { "/api/empresas/excluir": "administrador", "/api/empresas/nova": "administrador", "/api/empresa": "administrador", "/api/empresa/sugestao": "administrador", "/api/empresa/beneficio": "administrador", "/api/empresa/excecao-nbs": "administrador", "/api/usuarios": "administrador",
        "/api/backup/config": "administrador", "/api/nfe/emitir": "emissor", "/api/nfse/emitir": "emissor", "/api/nfse/confirmacao": "emissor", "/api/nfe/consultar": "emissor", "/api/nfe/cancelar": "emissor",
        "/api/tomadores/salvar": "emissor", "/api/tomadores/sugestao": "emissor", "/api/nfse/copiar": "emissor", "/api/tomadores/excluir": "emissor", "/api/lote/importar": "emissor", "/api/backup/fazer": "emissor",
        "/api/certificado": b.pfxBase64 ? "administrador" : "emissor", "/api/procurador": b.pfxBase64 ? "administrador" : "emissor",
        "/api/nfse/certificado": "administrador" };
      if (PERM[url.pathname]) usuarios.exigir(PERM[url.pathname]);
      switch (url.pathname) {
        case "/api/certificado": {
          // Um arquivo novo só substitui o salvo depois de aberto e conferido.
          const pfx = b.pfxBase64 ? Buffer.from(b.pfxBase64, "base64") : fs.existsSync(store.pfxPath) ? fs.readFileSync(store.pfxPath) : null;
          if (!pfx) throw usuario("Escolha o arquivo .pfx do certificado.");
          const novo = sefaz.abrirCertificado(pfx, String(b.senha || ""));
          const cfg = store.config();
          const cnpjEmp = docId(cfg.empresa.cnpj), cnpjCert = docId(novo.cnpj);
          if (cnpjEmp && cnpjCert && cnpjEmp.slice(0, 8) !== cnpjCert.slice(0, 8)) {
            throw usuario(`Este certificado é do CNPJ ${novo.cnpj}, mas a empresa selecionada é do CNPJ ${cfg.empresa.cnpj}. Selecione a empresa certa no topo ou crie uma nova.`);
          }
          if (!cnpjEmp && cnpjCert) {
            const outra = store.cnpjEmUso(cnpjCert, store.ativa);
            if (outra) { throw usuario(`Esse CNPJ já está cadastrado como "${outra.nome}". Selecione essa empresa no topo.`); }
            cfg.empresa = { ...cfg.empresa, cnpj: cnpjCert, razao: cfg.empresa.razao || String(novo.titular || "").replace(/:[0-9A-Z]{11,14}$/i, "") };
            store.salvarConfig(cfg);
          }
          if (b.pfxBase64) fs.writeFileSync(store.pfxPath, pfx);
          certs.set(store.ativa, novo);
          aposRenomear(store.renomearPeloCnpj());
          registro.operacao("abrir certificado", { empresa: store.ativa, novoArquivo: !!b.pfxBase64, validade: novo.validade });
          let avisoSenha = null;
          if (b.lembrar === true && senhas.disponivel) {
            try { fs.writeFileSync(arqSenha(store.atual.pasta), await senhas.cifrar(String(b.senha || ""))); }
            catch (e) { avisoSenha = "Certificado aberto, mas não consegui salvar a senha: " + e.message; }
          } else if (b.lembrar === false) fs.rmSync(arqSenha(store.atual.pasta), { force: true });
          return json(res, 200, { ...estado(), avisoSenha });
        }
        case "/api/procurador": {
          // Certificado do escritório: e-CNPJ ou e-CPF de quem recebeu a procuração eletrônica das empresas.
          const pfx = b.pfxBase64 ? Buffer.from(b.pfxBase64, "base64") : fs.existsSync(pfxProc) ? fs.readFileSync(pfxProc) : null;
          if (!pfx) throw usuario("Escolha o arquivo .pfx do certificado do escritório.");
          const novo = sefaz.abrirCertificado(pfx, String(b.senha || ""));
          fs.mkdirSync(PASTA_PROC, { recursive: true });
          if (b.pfxBase64) fs.writeFileSync(pfxProc, pfx);
          certProc = novo;
          registro.operacao("abrir certificado do escritório", { titular: novo.titular, novoArquivo: !!b.pfxBase64, validade: novo.validade });
          let avisoSenha = null;
          if (b.lembrar === true && senhas.disponivel) {
            try { fs.writeFileSync(arqSenha(PASTA_PROC), await senhas.cifrar(String(b.senha || ""))); }
            catch (e) { avisoSenha = "Certificado aberto, mas não consegui salvar a senha: " + e.message; }
          } else if (b.lembrar === false) fs.rmSync(arqSenha(PASTA_PROC), { force: true });
          return json(res, 200, { ...estado(), avisoSenha });
        }
        case "/api/procurador/esquecer": {
          fs.rmSync(arqSenha(PASTA_PROC), { force: true });
          return json(res, 200, estado());
        }
        case "/api/nfse/certificado": {
          if (ocupado) throw usuario("Espere a nota que está sendo enviada terminar.");
          const modo = b.modo === "procurador" ? "procurador" : "proprio";
          store.atualizarConfig((c) => { c.nfse.certificado = modo; });
          registro.operacao("certificado da NFS-e", { empresa: store.ativa, modo });
          return json(res, 200, estado());
        }
        case "/api/certificado/esquecer": {
          fs.rmSync(arqSenha(store.atual.pasta), { force: true });
          return json(res, 200, estado());
        }
        case "/api/empresas/excluir": {
          if (ocupado) throw usuario("Espere a nota que está sendo enviada terminar antes de excluir.");
          if (b.confirmar !== true) throw usuario("Confirme a exclusão.");
          const id = String(b.id || "");
          let para;
          try {
            const pasta = store.pastaDe(id); // senhas salvas não vão junto para "excluidas"
            for (const f of fs.readdirSync(pasta)) if (/^senha-.*\.dpapi$/.test(f)) fs.rmSync(path.join(pasta, f), { force: true });
            para = store.excluir(id);
          } catch (e) { throw usuario(e.message); }
          certs.delete(id); trocarCert();
          registro.operacao("excluir empresa", { empresa: id, guardadaEm: para });
          return json(res, 200, { ...estado(), guardadaEm: para });
        }
        case "/api/empresas/usar": {
          if (ocupado) throw usuario("Espere a nota que está sendo enviada terminar antes de trocar de empresa.");
          try { store.usar(String(b.id || "")); } catch (e) { throw usuario(e.message); }
          trocarCert();
          return json(res, 200, estado());
        }
        case "/api/empresas/nova": {
          if (ocupado) throw usuario("Espere a nota que está sendo enviada terminar antes de trocar de empresa.");
          store.nova(); trocarCert();
          return json(res, 200, estado());
        }
        case "/api/empresa": {
          const outra = store.cnpjEmUso(b.empresa?.cnpj, store.ativa);
          if (outra) throw usuario(`Esse CNPJ já está cadastrado como "${outra.nome}". Selecione essa empresa no topo.`);
          if (cert && cert.cnpj && docId(b.empresa?.cnpj) && docId(b.empresa.cnpj).slice(0, 8) !== docId(cert.cnpj).slice(0, 8))
            throw usuario(`O certificado aberto é do CNPJ ${cert.cnpj}. Para outra empresa, use "Nova empresa" no topo.`);
          // Sob a trava, relendo a configuração: outro computador pode ter avançado a numeração depois que esta tela abriu.
          // O próximo número nunca volta para um número já usado ou em uso.
          // Origem e data por campo do prestador; origens e sugestões só mudam por aqui e pelo botão da sugestão, nunca vindo da tela.
          const { origens: _o, sugestoes: _s, sugestoesRecusadas: _r, aConfirmar: _a, confirmados: _c, uf: _u, municipio: _n, ...enviada } = b.empresa || {};
          for (const k of CAMPOS_HISTORICO) delete enviada[k];
          if (enviada.cMun) {
            const m = municipio(enviada.cMun = dig(enviada.cMun));
            if (!m) throw usuario(`O código IBGE de município "${enviada.cMun}" não existe na tabela oficial. Confira em Configuração.`);
            [enviada.municipio, enviada.uf] = m;
          }
          store.atualizarConfig((cfg) => {
            const conf = confirmarCampos(cfg.empresa, enviada, `${quem().usuario} em ${quem().computador}`);
            const ed = cadastro.aplicarEdicao(cfg.empresa, enviada, { carregado: b.carregado && typeof b.carregado === "object" ? b.carregado : null,
              origensTela: b.origensTela && typeof b.origensTela === "object" ? b.origensTela : {}, por: `${quem().usuario} em ${quem().computador}` });
            cfg.empresa = { ...cfg.empresa, ...enviada, ...conf, ...ed.valores, origens: ed.origens, sugestoes: ed.sugestoes, sugestoesRecusadas: ed.sugestoesRecusadas,
              conferidoPor: `${quem().usuario} em ${quem().computador}`, conferidoEm: new Date().toISOString() };
            const ajusta = (tipo, grupo, novo, sMin, sMax) => {
              if (!novo) return;
              for (const t of [1, 2]) {
                const s = Number(novo.serie?.[t]), p = Number(novo.proximo?.[t]);
                if (s >= sMin && s <= sMax) grupo.serie[t] = s;
                // Um valor antigo da tela (ou menor que um número já usado) não faz a numeração voltar.
                if (p >= 1) grupo.proximo[t] = Math.max(p, store.minimoLivre(tipo, t, grupo.serie[t]));
              }
            };
            ajusta("nfe", cfg.nfe, b.nfe, 0, 889);
            ajusta("nfse", cfg.nfse, b.nfse, 1, 49999);
          });
          aposRenomear(store.renomearPeloCnpj());
          registro.operacao("salvar empresa", { empresa: store.ativa });
          return json(res, 200, estado());
        }
        case "/api/empresa/beneficio": {
          // Declaração do direito à redução: só acrescenta ao histórico da empresa (a anterior nunca é apagada nem trocada).
          if (b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const por = `${quem().usuario} em ${quem().computador}`, c = dig(b.cClassTrib);
          const nova = b.remover === true ? null : montarDeclaracao({ ...b, cClassTrib: c }, por);
          store.registrarHistorico("beneficio", c, () => nova, por);
          registro.operacao(nova ? "declarar direito à redução" : "retirar declaração de redução", { empresa: store.ativa, cClassTrib: c, ...(nova ? { responsavel: nova.responsavel, registro: nova.registro, inicio: nova.inicio, fim: nova.fim } : {}) });
          return json(res, 200, estado());
        }
        case "/api/empresa/excecao-nbs": {
          // Exceção de NBS do contador: como a declaração, só acrescenta ao histórico; revogar não apaga nada.
          if (b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const por = `${quem().usuario} em ${quem().computador}`, par = parNbs(b.cTribNac, b.nbs);
          // As recusas contam também pelas notas: estragar o arquivo do histórico não reabre uma exceção que o governo recusou.
          const recusadas = store.notas().filter((n) => n.status === "rejeitada" && n.excecaoNbs?.par === par).map((n) => ({ n, erros: recusasDeNbs(String(n.motivo).split(" | ")) })).filter((x) => x.erros.length)
            .map(({ n, erros }) => ({ par, declaracao: { ...n.excecaoNbs, recusa: { nota: n.chave, erros } } }));
          store.registrarHistorico("excecaoNbs", par, (linhas) => (b.revogar === true ? null : montarExcecao(b, por, [...linhas, ...recusadas])), por);
          registro.operacao(b.revogar === true ? "revogar exceção de NBS" : "registrar exceção de NBS", { empresa: store.ativa, par, ...(b.revogar === true ? {} : { responsavel: String(b.responsavel || "").slice(0, 120) }) });
          return json(res, 200, estado());
        }
        case "/api/empresa/sugestao": {
          if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const campo = String(b.campo || ""), valor = String(b.valor ?? "");
          if (!cadastro.CAMPOS_PRESTADOR.includes(campo)) throw usuario("Campo inválido.");
          const por = `${quem().usuario} em ${quem().computador}`;
          store.atualizarConfig((cfg) => {
            const mudar = b.acao === "aceitar" ? cadastro.aceitarSugestao : b.acao === "recusar" ? cadastro.recusarSugestao : null;
            if (!mudar) throw usuario("Ação inválida.");
            try { Object.assign(cfg.empresa, mudar(cfg.empresa, campo, valor, { por })); } catch (e) { throw e.usuario ? usuario(e.message) : e; }
          });
          registro.operacao(b.acao === "aceitar" ? "aceitar dado do Cadastro Nacional" : "recusar dado do Cadastro Nacional", { empresa: store.ativa, campo });
          return json(res, 200, estado());
        }
        case "/api/sefaz/status": {
          exigirCert();
          const t = tpAmbDe(b.tpAmb);
          return json(res, 200, await sefaz.status(t, codigoUF("PA") /* a única SEFAZ que o EmiteJá usa */, cert));
        }
        case "/api/nfe/emitir": return json(res, 200, await comTrava(() => emitirNFe(b)));
        case "/api/nfse/emitir": return json(res, 200, await comTrava(() => emitirNFSe(b)));
        case "/api/nfse/confirmacao": return json(res, 200, b.acao === "cancelar" ? cancelarConfirmacao(b) : await comTrava(() => emitirNFSe({ ...b, confirmacao: { id: b.id } })));
        case "/api/nfe/consultar": return json(res, 200, await comTrava(() => comRegistro("consultar", b, consultarNFe)));
        case "/api/nfe/cancelar": return json(res, 200, await comTrava(() => comRegistro("cancelar", b, cancelarNFe)));
        case "/api/tomadores/salvar": {
          // Edição na tela de tomadores: campo mudado vira "digitado" (ou "consulta pública", se veio dela e não foi mexido);
          // campo não mexido mantém a origem; origens e sugestões nunca vêm da tela.
          if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const doc = docId(b.tomador?.doc);
          if (doc && doc === docId(store.config().empresa.cnpj)) throw usuario("Esse é o CNPJ da própria empresa: os dados dela ficam em Configuração, não em tomadores.");
          const por = `${quem().usuario} em ${quem().computador}`;
          const t = store.mudarTomador(doc, (atual) => {
            const base = atual || { doc };
            const ed = cadastro.aplicarEdicao(base, b.tomador || {}, { campos: cadastro.CAMPOS_TOMADOR, carregado: b.carregado && typeof b.carregado === "object" ? b.carregado : null,
              origensTela: b.origensTela && typeof b.origensTela === "object" ? b.origensTela : {}, por });
            return { ...base, ...ed.valores, origens: ed.origens, sugestoes: ed.sugestoes, sugestoesRecusadas: ed.sugestoesRecusadas };
          });
          if (!t) throw usuario("Informe um CPF ou CNPJ válido.");
          registro.operacao("salvar tomador", { empresa: store.ativa });
          return json(res, 200, store.tomadores());
        }
        case "/api/nfse/copiar": return json(res, 200, { grupos: copia.GRUPOS_COPIA, itens: copiarNfse(b) });
        case "/api/nfe/visualizar": return json(res, 200, visualizarNfe(b));
        case "/api/nfse/visualizar": return json(res, 200, visualizarNfse(b));
        case "/api/nfse/previa-ibscbs": return json(res, 200, previaNfse(b));
        case "/api/nfse/regra-ibscbs": { // lote: a situação de IBS/CBS de cada nota antes de emitir (só lê; a emissão confere de novo)
          if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const cfg = store.config(), emp = cfg.empresa, tpAmb = tpAmbDe(b.tpAmb);
          return json(res, 200, { itens: (Array.isArray(b.itens) ? b.itens : []).slice(0, 300).map((d) => {
            const ib = decidirIbsCbs(emp, d || {}, tpAmb);
            let p = {};
            if (ib.situacao !== "bloquear") {
              const futura = competenciaFutura(d);
              if (futura) return { situacao: "bloquear", mensagens: [futura], pendencias: [], avisos: ib.avisos };
              try { const { chave, servico } = prepararNfse(emp, d || {}, { tpAmb, serie: cfg.nfse.serie[tpAmb] }); p = { previa: chave, servico }; }
              catch (e) { if (!e.usuario) throw e; return { situacao: "bloquear", mensagens: [e.message], pendencias: [], avisos: ib.avisos }; }
            }
            return { ...p, situacao: ib.situacao, mensagens: ib.mensagens, pendencias: ib.pendencias, avisos: ib.avisos, ...(ib.situacao === "confirmar" ? { confirmacao: chaveConfirmacao(emp, d || {}, tpAmb) } : {}) };
          }) });
        }
        case "/api/tomadores/sugestao": {
          if (b.empresa && b.empresa !== store.ativa) throw usuario("A empresa selecionada mudou. Atualize a tela.");
          const campo = String(b.campo || ""), valor = String(b.valor ?? "");
          if (!cadastro.CAMPOS_TOMADOR.includes(campo)) throw usuario("Campo inválido.");
          const mudar = b.acao === "aceitar" ? cadastro.aceitarSugestaoTomador : b.acao === "recusar" ? cadastro.recusarSugestao : null;
          if (!mudar) throw usuario("Ação inválida.");
          const por = `${quem().usuario} em ${quem().computador}`;
          const t = store.mudarTomador(b.doc, (atual) => {
            if (!atual) throw usuario("Tomador não encontrado nesta empresa.");
            try { return { ...atual, ...mudar(atual, campo, valor, { por }) }; } catch (e) { throw e.usuario ? usuario(e.message) : e; }
          });
          if (!t) throw usuario("Tomador não encontrado nesta empresa.");
          registro.operacao(b.acao === "aceitar" ? "aceitar dado do tomador" : "recusar dado do tomador", { empresa: store.ativa, campo });
          return json(res, 200, store.tomadores());
        }
        case "/api/tomadores/excluir": store.excluirTomador(String(b.doc || "")); return json(res, 200, store.tomadores());
        case "/api/validar": {
          // Valida uma nota (chave) ou todas as NFS-e autorizadas/canceladas de uma competência da empresa indicada.
          const loja = store.lojaDe(String(b.empresa || "")) || store.atual;
          const usaCert = !!b.consultar && (b.empresa || store.ativa) === store.ativa && certNfse();
          const alvo = b.chave ? [loja.nota(String(b.chave))].filter(Boolean)
            : loja.notas().filter((n) => n.tipo === "nfse" && ["autorizada", "cancelada", "substituida"].includes(n.status) && (!b.competencia || competenciaDe(n) === b.competencia) && (!b.tpAmb || n.tpAmb === Number(b.tpAmb)));
          if (!alvo.length) throw usuario("Nenhuma NFS-e autorizada para validar com esses filtros.");
          if (alvo.some((n) => n.tipo !== "nfse")) throw usuario("A validação automática é só para NFS-e por enquanto.");
          const out = [];
          for (const reg of alvo.slice(0, 200)) {
            const r = await validarNfse(reg, loja, {
              consultar: usaCert ? async (t, ch) => (await nfse.consultarNfse(t, ch, certNfse())).nfseXml : null,
              pdf: b.pdf === false ? null : () => pdfDaNota(reg, loja.lerXml(reg, "nfse"), loja),
              token: TOKEN,
            });
            out.push({ chave: reg.chave, numero: reg.nNFSe || reg.numero, cliente: reg.cliente, ...r });
            loja.salvarNota({ chave: reg.chave, validacao: { ok: r.ok, quando: r.quando, porTipo: r.porTipo } });
          }
          registro.operacao("validar", { empresa: b.empresa || store.ativa, notas: out.length, comProblema: out.filter((x) => !x.ok).length });
          return json(res, 200, { consultouOficial: !!usaCert, notas: out });
        }
        case "/api/usuarios": {
          const l = usuarios.salvar(b.lista);
          registro.operacao("usuarios", { quantidade: l.length });
          return json(res, 200, { atual: usuarios.atual(), lista: l });
        }
        case "/api/backup/config": {
          const destino = String(b.destino || "").trim();
          backup.salvarConfig(store.DADOS, { ...backup.config(store.DADOS), destino, automatico: b.automatico !== false });
          return json(res, 200, backup.config(store.DADOS));
        }
        case "/api/backup/fazer": {
          const r = await backup.fazer(store.DADOS, String(b.destino || backup.config(store.DADOS).destino || ""));
          registro.operacao("backup", { destino: r.destino, copiados: r.copiados, conferidos: r.conferidos, problemas: r.totalProblemas, preservados: r.preservados, recusados: r.totalRecusados });
          return json(res, 200, r);
        }
        case "/api/backup/conferir": {
          const destino = String(b.destino || backup.config(store.DADOS).destino || "").trim();
          if (!destino) throw usuario("Informe a pasta do backup que deseja conferir.");
          const r = await backup.conferir(path.join(destino, "EmiteJa-backup"));
          registro.operacao("conferir backup", { destino, conferidos: r.conferidos, problemas: r.totalProblemas });
          return json(res, 200, r);
        }
        case "/api/lote/importar": return json(res, 200, await loteImportar(b));
        case "/api/sair": json(res, 200, { ok: true }); setTimeout(() => process.exit(0), 300); return;
      }
    }
    json(res, 404, { erro: "Não encontrado." });
  } catch (e) { falha(res, e); }
});

function abrirNavegador(url) {
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: "ignore", windowsHide: true }).unref(); } catch {}
}

function ouvir(porta, tentativas = 8) {
  server.once("error", (e) => {
    if (e.code === "EADDRINUSE" && tentativas > 0) return ouvir(porta + 1, tentativas - 1);
    console.error(e); process.exit(1);
  });
  server.listen(porta, "127.0.0.1", () => {
    const url = `http://127.0.0.1:${porta}/?t=${TOKEN}`;
    console.log(`EmiteJá aberto em ${url}`);
    console.log(`Pasta dos dados: ${store.DADOS}`);
    console.log("Feche esta janela para encerrar o EmiteJá.");
    if (!process.env.EMITEJA_NAO_ABRIR) abrirNavegador(url);
  });
}
ouvir(Number(process.env.EMITEJA_PORTA || 8723));
abrirSalvas();
// Organiza as notas antigas nas pastas novas depois que a tela já abriu (não atrasa a abertura).
setTimeout(async () => {
  try { const n = store.migrarTodas(); if (n) console.log(`${n} arquivos de notas antigas copiados para as pastas novas.`); } catch (e) { console.error(e); }
  // Backup automático uma vez por dia, se houver destino configurado (se dois computadores fizerem juntos, o resultado é o mesmo).
  const bc = backup.config(store.DADOS);
  if (bc.destino && bc.automatico !== false && (!bc.ultimo || Date.now() - Date.parse(bc.ultimo.quando) > 20 * 3600e3)) {
    try { const r = await backup.fazer(store.DADOS, bc.destino); registro.operacao("backup automático", { destino: r.destino, copiados: r.copiados, problemas: r.totalProblemas, preservados: r.preservados, recusados: r.totalRecusados }); console.log(`Backup feito em ${r.destino}.`); }
    catch (e) { registro.erroComunicacao("Backup", { erro: e.message }); console.error("Backup automático falhou:", e.message); }
  }
}, 3000);
