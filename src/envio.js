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
      t.resultado = e.naoEnviado ? "nao_enviada" : "sem_resposta";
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

/** Impressão digital do conteúdo da DPS: o XML montado com número, série e data fixos e sempre com o código municipal. */
export function hashConteudoDps(emp, dados, { tpAmb, versao, leiaute, semIm, semPisCofins, subst = null }) {
  const { xml } = nfse.montarDps(emp, dados, { tpAmb, serie: 1, nDPS: 1, agora: new Date(0), versao, leiaute, semIm, semPisCofins, semCTribMun: false, subst });
  return crypto.createHash("sha256").update(xml).digest("hex");
}

export function pedirConfirmacao({ hash, opc, cTribMun, codigo, mensagem, agora = new Date() }) {
  return {
    id: crypto.randomUUID(), tipo: "E0314", hash, cTribMun, codigo, mensagem: String(mensagem || "").slice(0, 500),
    opc: { versao: opc.versao, leiaute: opc.leiaute, semIm: !!opc.semIm, semPisCofins: !!opc.semPisCofins },
    criadoEm: agora.toISOString(), validoAte: new Date(agora.getTime() + VALIDADE_CONFIRMACAO_MS).toISOString(),
    consequencias: CONSEQUENCIAS_E0314,
  };
}

/** Confere um pedido antes de usar. Lança erro de usuário com o motivo. */
export function validarConfirmacao(pedido, { id, hash, agora = new Date() }) {
  const nao = (msg) => { throw Object.assign(new Error(msg), { usuario: true }); };
  if (!pedido || pedido.id !== id) nao("Não há confirmação pendente para esta nota. Emita de novo.");
  if (pedido.usadoEm) nao(`Esta confirmação já foi usada em ${new Date(pedido.usadoEm).toLocaleString("pt-BR")}. Para outra tentativa, emita de novo.`);
  if (pedido.canceladoEm) nao("Esta emissão foi interrompida pelo usuário. Para tentar outra vez, emita de novo.");
  if (agora.getTime() > Date.parse(pedido.validoAte)) nao("A confirmação venceu (30 minutos). Emita de novo para o Emissor Nacional conferir os dados outra vez.");
  if (pedido.hash !== hash) nao("Os dados da nota ou da empresa mudaram depois da recusa. Emita de novo: a confirmação vale só para os dados recusados.");
  return true;
}
