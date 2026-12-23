// Exceção para NBS que o Anexo VIII não relaciona ao serviço: só com justificativa escrita do contador responsável, registrada no
// histórico da empresa e confirmada em cada nota. Ela dispensa SÓ a conferência NBS x serviço: classificação tributária, redução,
// proibições (ex.: 020202 na contabilidade) e NBS inexistente continuam conferidos à parte, e recusa do governo encerra a exceção.
import ANEXO_B from "./anexo-b.json";
import { FONTE_ANEXO_VIII, incompatibilidadeNbs, nbsNoAnexoB } from "./nbs-correlacao.js";
import { contadorResponsavel } from "./beneficio.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const erro = (msg) => Object.assign(new Error(msg), { usuario: true });
export const parNbs = (cTribNac, nbs) => `${dig(cTribNac)}-${dig(nbs)}`;
const ANEXO = FONTE_ANEXO_VIII.sha256;
const msgRecusada = (d) => `O Emissor Nacional já recusou uma nota com o NBS ${d.nbs} no serviço ${d.cTribNac} (${d.recusa.erros.join(" | ")}). A exceção do contador não vale contra a recusa do governo: corrija o NBS ou o código do serviço.`;

/** Confere e monta a exceção a gravar. b: { cTribNac, nbs, justificativa, responsavel, registro, confirmar }; historico: linhas já gravadas. */
export function montarExcecao(b, por, historico = [], agora = new Date()) {
  const nbs = dig(b.nbs), cTribNac = dig(b.cTribNac), par = parNbs(cTribNac, nbs);
  if (!Object.hasOwn(ANEXO_B.codigos, cTribNac)) throw erro(`O código de serviço ${cTribNac || "(vazio)"} não existe na lista nacional.`);
  if (!nbsNoAnexoB(nbs)) throw erro(`O NBS ${nbs || "(vazio)"} não existe na lista oficial: o governo recusa (E0316), e exceção não resolve.`);
  const divergencia = incompatibilidadeNbs(nbs, cTribNac);
  if (!divergencia) throw erro(`O NBS ${nbs} não diverge do serviço ${cTribNac} pelo Anexo VIII: não há exceção a registrar.`);
  const recusada = historico.find((l) => l.par === par && l.declaracao?.recusa && l.declaracao.anexo === ANEXO);
  if (recusada) throw erro(msgRecusada(recusada.declaracao));
  const justificativa = String(b.justificativa || "").replace(/\s+/g, " ").trim().slice(0, 1000);
  if (justificativa.length < 30 || justificativa.split(" ").length < 5) throw erro("Escreva a justificativa do contador para usar este NBS neste serviço (pelo menos 30 caracteres).");
  const contador = contadorResponsavel(b);
  if (b.confirmar !== true) throw erro(`Leia a divergência e marque a confirmação para registrar a exceção: ${divergencia}`);
  return { par, cTribNac, nbs, divergencia, anexo: ANEXO, justificativa, ...contador, por, em: agora.toISOString() };
}

/** Exceção em vigor para o par: { excecao } ou { motivo } dizendo por que não vale. */
export function excecaoNbs(emp, cTribNac, nbs) {
  if (emp.excecoesNbsErro) return { motivo: emp.excecoesNbsErro };
  const d = (emp.excecoesNbs || []).find((x) => x.par === parNbs(cTribNac, nbs));
  if (!d) return { motivo: 'Se o contador responsável entende que este NBS é o certo, ele pode registrar uma exceção justificada em Configuração, "Exceção de NBS".' };
  if (d.anexo !== ANEXO) return { motivo: "A tabela oficial mudou depois da exceção registrada pelo contador: ela precisa ser analisada e registrada de novo." };
  if (d.recusa) return { motivo: msgRecusada(d) };
  return { excecao: d };
}

/** Erros do Emissor Nacional que recusam o NBS (E0316, E0322 ou qualquer um que cite o NBS). */
export const recusasDeNbs = (erros) => (erros || []).map(String).filter((m) => /\bc?NBS\b|E0316|E0322/i.test(m));
