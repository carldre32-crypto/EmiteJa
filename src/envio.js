// Envio da DPS com histórico de tentativas e reenvio controlado.
// Cada tentativa (XML assinado, recusa, campo retirado, motivo do reenvio) fica registrada; nenhum campo sai em silêncio.
// O E0314 (código de tributação municipal recusado) só é retirado sozinho na Produção Restrita. Em produção o envio
// para e o usuário confirma, uma vez, para aquela nota e aqueles dados (ver pedirConfirmacao/validarConfirmacao).
import crypto from "node:crypto";
import * as nfse from "./nfse.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
export const VALIDADE_CONFIRMACAO_MS = 30 * 60 * 1000;

export const CONSEQUENCIAS_E0314 =
  "Sem o código municipal, a NFS-e sai com a descrição nacional do serviço (e não a da lista da prefeitura). " +
  "A prefeitura pode exigir o código municipal; se ele estiver errado ou desatualizado no cadastro da empresa, a nota pode precisar ser substituída. " +
  "Antes de confirmar, confira o código com a lista de serviços do município ou com a prefeitura.";

/**
 * Decide o que fazer depois de uma recusa. Devolve:
 * - { opc, retirado, motivo } para reenviar com outra opção;
 * - { parar: "E0314", codigo, mensagem } quando a decisão é do usuário (produção);
 * - null quando não há o que o EmiteJá saiba corrigir.
 */
export function proximaAcao(erros, opc, { tpAmb, emp, dados }) {
  if (opc.confirmacao) return null; // reenvio confirmado: vai exatamente o conteúdo confirmado; qualquer recusa para aqui
  const achar = (re) => erros.find((m) => re.test(m)) || "";
  if (nfse.erroDeVersao(erros) && !opc.versaoTrocada) {
    const v = nfse.outraVersao(opc.versao);
    return { opc: { ...opc, versao: v, versaoTrocada: true }, retirado: null, motivo: `Versão do esquema ${opc.versao} recusada (E1235); reenvio na versão ${v}.` };
  }
  if (nfse.erroDeLeiaute(erros)) {
    const l = nfse.LEIAUTES.find((x) => x !== opc.leiaute);
    return { opc: { ...opc, leiaute: l }, retirado: null, motivo: `Posição do indDest recusada (E1235); reenvio no leiaute ${l}.` };
  }
  if (erros.some((m) => /E0120/.test(m)) && !opc.semIm && dig(emp.im)) {
    return { opc: { ...opc, semIm: true }, retirado: "IM", motivo: `Inscrição municipal ${dig(emp.im)} recusada (E0120); reenvio sem ela.` };
  }
  const cTribMun = dig(dados.cTribMun || emp.cTribMun);
  if (erros.some((m) => /E0314/.test(m)) && !opc.semCTribMun && cTribMun) {
    if (Number(tpAmb) === 1) return { parar: "E0314", codigo: "E0314", mensagem: achar(/E0314/), cTribMun };
    return { opc: { ...opc, semCTribMun: true }, retirado: "cTribMun", motivo: `O ambiente de teste recusou o código municipal ${cTribMun} (E0314); reenvio sem ele.` };
  }
  if (nfse.erroDePisCofins(erros) && !opc.semPisCofins) {
    return { opc: { ...opc, semPisCofins: true }, retirado: "tribFed/piscofins", motivo: "Grupo PIS/COFINS recusado; reenvio sem ele (o grupo é opcional)." };
  }
  return null;
}

// Aviso que fica na nota para cada campo retirado.
const AVISO = {
  IM: (t) => `A inscrição municipal foi retirada da DPS (recusa E0120).`,
  cTribMun: (t, c) => Number(t) === 1
    ? `A NFS-e saiu sem o código municipal ${c}: o Emissor Nacional recusou (E0314) e o envio sem ele foi confirmado pelo usuário.`
    : `O ambiente de teste recusou o código municipal ${c} (E0314); a nota de teste saiu sem ele.`,
  "tribFed/piscofins": () => `O grupo PIS/COFINS foi retirado da DPS por recusa do Emissor Nacional.`,
};
export function avisosDeEnvio(tentativas, tpAmb, cTribMun) {
  return [...new Set(tentativas.filter((t) => t.retirado).map((t) => AVISO[t.retirado]?.(tpAmb, cTribMun)).filter(Boolean))];
}

/**
 * Executa as tentativas. Funções injetadas (para testar sem rede):
 * - montar(opc) -> { xml }
 * - enviar(xml) -> resultado de nfse.emitir (pode lançar erro; e.assinado traz o XML assinado se chegou a assinar)
 * - guardar(n, xmlAssinado) -> nome do arquivo gravado (nunca regrava tentativas anteriores)
 * Devolve { r, opc, tentativas, parar?, erro? }.
 */
export async function enviarComTentativas({ opc, tpAmb, emp, dados, montar, enviar, guardar, max = 5, agora = () => new Date() }) {
  const tentativas = [];
  let motivo = opc.semCTribMun && opc.confirmacao ? "Reenvio sem o código municipal confirmado pelo usuário." : null;
  let retirado = opc.semCTribMun && opc.confirmacao ? "cTribMun" : null;
  for (let n = 1; ; n++) {
    const dps = montar(opc);
    const t = { n, em: agora().toISOString(), tpAmb: Number(tpAmb), versao: opc.versao, leiaute: opc.leiaute, retirado, motivoReenvio: motivo };
    tentativas.push(t);
    let r;
    try {
      r = await enviar(dps.xml);
    } catch (e) {
      t.arquivo = e.assinado ? guardar(n, e.assinado) : undefined;
      t.resultado = e.naoEnviado ? "nao_enviada" : e.indeterminado ? "indeterminado" : "sem_resposta";
      if (e.http) t.http = e.http;
      t.erro = String(e.message || e).slice(0, 500);
      return { opc, tentativas, erro: e, dps };
    }
    t.arquivo = r.assinado ? guardar(n, r.assinado) : undefined;
    if (r.autorizada) { t.resultado = "autorizada"; return { r, opc, tentativas, dps }; }
    t.resultado = "rejeitada";
    t.http = r.status;
    t.erros = (r.erros || []).map((m) => String(m).slice(0, 500));
    if (n >= max) return { r, opc, tentativas, dps };
    const a = proximaAcao(r.erros || [], opc, { tpAmb, emp, dados });
    if (!a) return { r, opc, tentativas, dps };
    if (a.parar) return { r, opc, tentativas, dps, parar: a };
    opc = a.opc; retirado = a.retirado; motivo = a.motivo;
  }
}

// ---------- confirmação do E0314 em produção ----------
//
// Ciclo de vida do pedido (guardado na nota recusada, em nota.confirmacao):
//   pendente -> reservada (um clique foi aceito; trava contra duplo clique e outro computador)
//            -> transmissao_iniciada (o XML saiu para o Emissor Nacional) -> consumida (houve resposta)
//   pendente -> cancelada (o usuário desistiu)          pendente -> expirada (passou do prazo)
// Falha local antes da transmissão (sem certificado, nota pendente, erro ao montar) ou falha de conexão em que o governo
// certamente não recebeu: a reserva é desfeita e o pedido volta a pendente. Se o envio saiu e não houve resposta, o pedido
// fica em transmissao_iniciada: nada é reenviado sozinho; a nota nova precisa ser consultada.

export const RESERVA_MAX_MS = 3 * 60 * 1000; // reserva de um programa que fechou no meio, antes de transmitir

/** O XML sem o que não muda o conteúdo fiscal: Id, data e hora de emissão, série e número da DPS. */
export function normalizarDps(xml) {
  return String(xml)
    .replace(/(<infDPS\b[^>]*\bId=")[^"]*"/, '$1"')
    .replace(/<dhEmi>[^<]*<\/dhEmi>/, "<dhEmi/>")
    .replace(/<serie>[^<]*<\/serie>/, "<serie/>")
    .replace(/<nDPS>[^<]*<\/nDPS>/, "<nDPS/>");
}
export const hashDps = (xml) => crypto.createHash("sha256").update(normalizarDps(xml)).digest("hex");
const tagDe = (xml, n) => (String(xml).match(new RegExp(`<${n}>([^<]*)</${n}>`)) || [])[1] || "";

/** Parâmetros da tentativa recusada que definem o conteúdo da DPS (tudo o que montarDps recebe, menos número e hora). */
export function parametrosDaTentativa(xml, opc, tpAmb) {
  return { tpAmb: Number(tpAmb), versao: opc.versao, leiaute: opc.leiaute, semIm: !!opc.semIm, semPisCofins: !!opc.semPisCofins,
    subst: opc.subst || null, dCompet: tagDe(xml, "dCompet"), serie: tagDe(xml, "serie"), nDPS: tagDe(xml, "nDPS") };
}

/** Remonta a DPS recusada com os parâmetros guardados e os dados de agora (empresa e nota) e devolve a impressão digital. */
export function hashConteudoDps(emp, dados, params) {
  const { xml } = nfse.montarDps(emp, { ...dados, competencia: params.dCompet || dados.competencia }, {
    tpAmb: params.tpAmb, serie: params.serie || 1, nDPS: params.nDPS || 1, versao: params.versao, leiaute: params.leiaute,
    semIm: params.semIm, semPisCofins: params.semPisCofins, semCTribMun: false, subst: params.subst || null });
  return hashDps(xml);
}

/** Opções de envio da tentativa confirmada: exatamente as da recusada, sem o código municipal. */
export const opcoesConfirmadas = (params, id) => ({ versao: params.versao, leiaute: params.leiaute, semIm: params.semIm, semPisCofins: params.semPisCofins,
  subst: params.subst || null, semCTribMun: true, confirmacao: id });

export function pedirConfirmacao({ xmlRecusado, opc, tpAmb, cTribMun, codigo, mensagem, agora = new Date() }) {
  return {
    id: crypto.randomUUID(), tipo: "E0314", hash: hashDps(xmlRecusado), params: parametrosDaTentativa(xmlRecusado, opc, tpAmb),
    cTribMun, codigo, mensagem: String(mensagem || "").slice(0, 500),
    criadoEm: agora.toISOString(), validoAte: new Date(agora.getTime() + VALIDADE_CONFIRMACAO_MS).toISOString(),
    consequencias: CONSEQUENCIAS_E0314,
  };
}

export function estadoConfirmacao(p, agora = new Date()) {
  if (!p) return null;
  if (p.canceladoEm) return "cancelada";
  if (p.consumidaEm || p.usadoEm) return "consumida";
  if (p.transmissaoIniciadaEm) return "transmissao_iniciada";
  if (p.reservadaEm && agora.getTime() - Date.parse(p.reservadaEm) < RESERVA_MAX_MS) return "reservada";
  if (agora.getTime() > Date.parse(p.validoAte)) return "expirada";
  return "pendente";
}

const nao = (msg) => { throw Object.assign(new Error(msg), { usuario: true }); };
const MSG = {
  reservada: "Esta confirmação já está sendo usada (outro clique ou outro computador). Aguarde o resultado.",
  transmissao_iniciada: "A nota já foi enviada com esta confirmação e o resultado não chegou. Não reenvie: use \"Consultar\" em Notas emitidas.",
  consumida: "Esta confirmação já foi usada. Para outra tentativa, emita de novo.",
  cancelada: "Esta emissão foi interrompida pelo usuário. Para tentar outra vez, emita de novo.",
  expirada: "A confirmação venceu (30 minutos). Emita de novo para o Emissor Nacional conferir os dados outra vez.",
};

/** Confere o pedido e devolve os campos da reserva. Lança erro de usuário com o motivo. */
export function reservarConfirmacao(p, { id, hash, por = "", agora = new Date() }) {
  if (!p || p.id !== id) nao("Não há confirmação pendente para esta nota. Emita de novo.");
  const e = estadoConfirmacao(p, agora);
  if (e !== "pendente") nao(MSG[e]);
  if (p.hash !== hash) nao("Os dados da nota ou da empresa mudaram depois da recusa. Emita de novo: a confirmação vale só para os dados recusados.");
  return { reservadaEm: agora.toISOString(), reservadaPor: por };
}
export const liberarConfirmacao = (motivo, agora = new Date()) => ({ reservadaEm: null, reservadaPor: null, ultimaFalhaLocal: { em: agora.toISOString(), motivo: String(motivo).slice(0, 300) } });
export const iniciarTransmissao = (novaChave, agora = new Date()) => ({ transmissaoIniciadaEm: agora.toISOString(), novaNota: novaChave });
export const consumirConfirmacao = (resultado, agora = new Date()) => ({ consumidaEm: agora.toISOString(), resultado });

export function cancelarPedido(p, { id, por = "", agora = new Date() }) {
  if (!p || p.id !== id) nao("Não há confirmação pendente com esse identificador.");
  const e = estadoConfirmacao(p, agora);
  if (e !== "pendente" && e !== "expirada") nao(MSG[e]);
  return { canceladoEm: agora.toISOString(), canceladoPor: por };
}

/** Visão do pedido para a tela, com o estado calculado agora. */
export const pedidoParaTela = (p, agora = new Date()) => (p ? { ...p, estado: estadoConfirmacao(p, agora) } : null);
