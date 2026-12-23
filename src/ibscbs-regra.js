// Regras de IBS/CBS na emissão de NFS-e: quando o grupo IBSCBS é obrigatório e se o grupo enviado está completo.
// Aplicadas no servidor, antes de reservar número, para emissão avulsa, cópia e lote (todas passam por /api/nfse/emitir).
//
// O que NÃO faz: não escolhe nem troca a classificação (CST, cClassTrib, cIndOp); não calcula o imposto que vai na
// DPS (quem calcula é o Sistema Nacional); não mexe nos dados da nota. Só diz "pode", "pode com confirmação" ou "não pode".
import crypto from "node:crypto";
import DADOS from "./lc214-dados.json";
import ANEXO_B from "./anexo-b.json";
import CINDOP from "./cindop.json";
import { classTribDoNbs, incompatibilidadeNbs, nbsDoServico, nbsNoAnexoB, FONTE_ANEXO_VIII } from "./nbs-correlacao.js";
import { excecaoNbs } from "./excecao-nbs.js";
import { CRONOGRAMA } from "./ibscbs-cronograma.js";
import { agoraBelem, docValido } from "./nfe.js";
import { regimeDaEmpresa } from "./regime.js";
import { faltasNfse } from "./faltas.js";
import { direitoReducao, temReducao } from "./beneficio.js";

// Tabelas oficiais usadas nas conferências (src/lc214-dados.json): scripts/gerar-lc214.mjs (pacote @sinete/ibs-cbs-dados
// 2026.9.3, LC 214 e PDF) e depois scripts/atualizar-tabelas-rfb.mjs (versão em produção da Calculadora da RFB).
export const TABELAS = {
  cstECClassTrib: "códigos, CST, nomes, reduções e uso em NFS-e pela Calculadora da RFB (versão abaixo); artigo da LC 214 e trecho grifado pela IT 2025.002 v1.60 (22/06/2026, sha256 1448cb63…4fd664654). A Calculadora V0073 anunciou a tabela da IT 2025.002 v1.71 (30/10/2026), mas o PDF da v1.71 não foi conferido: classificação nova ou com texto mudado tem o fundamento marcado como pendente",
  calculadora: `Calculadora de Tributos da RFB ${DADOS.tabelasRfb.versaoDb} (${DADOS.tabelasRfb.dataVersaoDb.split("-").reverse().join("/")}), dados abertos oficiais: cClassTrib, nome, reduções, uso em NFS-e, exigência do grupo IBS/CBS e do grupo de tributação regular (scripts/atualizar-tabelas-rfb.mjs, obtido em ${DADOS.tabelasRfb.obtidoEm})`,
  nbs: `${FONTE_ANEXO_VIII.documento}, publicado em ${FONTE_ANEXO_VIII.publicadoEm.split("-").reverse().join("/")} (sha256 ${FONTE_ANEXO_VIII.sha256.slice(0, 8)}…); NBS fora dele: pares do validador da Calculadora ${DADOS.tabelasRfb.versaoDb}, só como alternativa`,
  cIndOp: `${CINDOP.fonte.principal.documento}, publicado em ${CINDOP.fonte.principal.publicadoEm.split("-").reverse().join("/")} (sha256 ${CINDOP.fonte.principal.sha256.slice(0, 8)}…); existência pela lista do Anexo VII v1.03 (o Emissor recusou com E0901 um código só do Anexo I, 17/12/2026); divergências registradas com o Anexo C v1.01`,
  geradoEm: DADOS.geradoEm,
  anexoB: `${ANEXO_B.fonte.documento}, publicado em ${ANEXO_B.fonte.publicadoEm.split("-").reverse().join("/")} (sha256 ${ANEXO_B.fonte.sha256.slice(0, 8)}…)`,
  leiaute: "DPS 1.02, XSD oficial de 08/12/2026 (grupo IBSCBS e cIndOp opcionais no esquema; cIndOp com 6 dígitos) e Anexo I v1.02 de 10/12/2026 (cIndOp obrigatório se o cClassTrib exige o grupo, E0860; proibido se não exige, E0859)",
};

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const dataBr = (iso) => iso.split("-").reverse().join("/");

/** Categoria do contribuinte para o cronograma: "mei", "simples" (ME/EPP) ou "normal"; undefined sem CRT informado. */
export function categoriaDaEmpresa(emp = {}) {
  return { 1: "normal", 2: "mei", 3: "simples" }[regimeDaEmpresa(emp, "").opSimpNac];
}

/** Subitem da lista da LC 116 a partir do código de tributação nacional (6 dígitos: item, subitem, desdobro). Ex.: 171901 -> "17.19". */
export const subitemLc116 = (cTribNac) => { const c = dig(cTribNac); return c.length === 6 ? `${Number(c.slice(0, 2))}.${c.slice(2, 4)}` : ""; };

/**
 * Desde quando o grupo IBS/CBS é obrigatório para esta empresa e este serviço, pelo cronograma oficial.
 * Código de tributação nacional (cTribNac, Anexo B da NFS-e): itens 01 a 40 = lista da LC 116; item 99 = serviços sem
 * ISSQN e ICMS (alíneas e a h). Código ausente, fora do formato de 6 dígitos ou que não está no Anexo B oficial
 * (src/anexo-b.json, gerado por scripts/gerar-anexo-b.py): indeterminado, sem data (quem chama não decide sozinho).
 * Devolve { desde: "AAAA-MM-DD" | null, regra, fonte, indeterminado?: texto }.
 */
export function inicioObrigatoriedade({ categoria, cTribNac, plataformaDigital = false }) {
  if (!categoria) return { desde: null, regra: "", fonte: CRONOGRAMA.fonte, indeterminado: "Não dá para saber se o IBS/CBS é obrigatório: falta o regime tributário (CRT) da empresa em Configuração." };
  const c = dig(cTribNac);
  const item = Number(c.slice(0, 2));
  const formato = /^\d{6}$/.test(String(cTribNac ?? "").trim());
  if (!formato || !ANEXO_B.codigos[c]) {
    const motivo = !c ? "a nota está sem código de tributação nacional"
      : !formato ? `o código de tributação nacional "${String(cTribNac).trim()}" não tem 6 dígitos`
      : `o código de tributação nacional "${c}" não existe na lista nacional de serviços (Anexo B v1.01 da NFS-e)`;
    return { desde: null, regra: "", fonte: CRONOGRAMA.fonte, indeterminado: `Não dá para saber se o IBS/CBS é obrigatório: ${motivo}. Corrija o código do serviço antes de emitir.` };
  }
  const subitem = subitemLc116(c), daLista = item <= 40;
  const r = CRONOGRAMA.regras.find((x) => x.categorias.includes(categoria) && (
    x.plataforma ? plataformaDigital : x.subitens ? x.subitens.includes(subitem) : x.listaLc116 ? daLista : true));
  return { desde: r.desde, regra: r.texto, fonte: CRONOGRAMA.fonte };
}

/**
 * De onde vem a classificação da nota. A da própria nota (substituição) manda sempre que existir, mesmo vazia ou
 * incompleta: nunca é trocada em silêncio pela da Configuração. Sem classificação na nota, vale a da Configuração.
 * Devolve { origem: "nota" | "empresa", campos: { cst, cClassTrib, cIndOp } (só dígitos) }.
 */
export function origemDaClassificacao(emp = {}, d = {}) {
  const daNota = d.ibsCbs && typeof d.ibsCbs === "object";
  const f = daNota ? d.ibsCbs : { cst: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp };
  // Campo com letras ou símbolos (ex.: "10030A1") não vira número em silêncio: é marcado para a conferência recusar.
  const sujos = ["cst", "cClassTrib", "cIndOp"].filter((k) => f[k] != null && String(f[k]).trim() !== "" && !/^\d+$/.test(String(f[k]).trim()));
  return { origem: daNota ? "nota" : "empresa", campos: { cst: dig(f.cst), cClassTrib: dig(f.cClassTrib), cIndOp: dig(f.cIndOp) }, sujos };
}

/**
 * De onde veio cada valor fiscal que vai na DPS (gravado na nota para rastrear). Regra de precedência (a mesma de montarDps):
 * - cTribNac, cTribMun e cNBS: campo a campo; o da nota manda, e só o campo vazio na nota usa a Configuração;
 * - IBS/CBS (CST, cClassTrib, cIndOp): o grupo inteiro; com classificação na nota vale só a da nota, nunca completada
 *   pela Configuração; sem ela, vale a da Configuração inteira.
 * Cada campo: { valor, origem: "nota" | "configuracao" | "vazio", configuracao (valor da Configuração, se diferente) }.
 */
export function origemDosCampos(emp = {}, d = {}) {
  const r = {};
  for (const k of ["cTribNac", "cTribMun", "cNBS"]) {
    const n = dig(d[k]), e = dig(emp[k]);
    r[k] = { valor: n || e, origem: n ? "nota" : e ? "configuracao" : "vazio", ...(n && n !== e ? { configuracao: e } : {}) };
  }
  const { origem, campos } = origemDaClassificacao(emp, d), daEmpresa = origemDaClassificacao(emp, {}).campos;
  const vazio = !campos.cst && !campos.cClassTrib && !campos.cIndOp;
  for (const k of ["cst", "cClassTrib", "cIndOp"])
    r[k] = { valor: campos[k], origem: vazio ? "vazio" : origem === "nota" ? "nota" : "configuracao", ...(origem === "nota" && campos[k] !== daEmpresa[k] ? { configuracao: daEmpresa[k] } : {}) };
  return r;
}

/**
 * Ajusta a origem fiscal ao que a DPS enviada de fato levou: um reenvio pode retirar um campo (ex.: cTribMun depois
 * de E0314). Campo que não foi: valor "" e origem "vazio", com o valor e a origem de antes em `retirado` (e o motivo,
 * pelas tentativas). O histórico de cada tentativa continua em `tentativas`.
 */
export function origemConformeDps(origem, xml, tentativas = []) {
  if (!origem) return origem;
  const g = (t, txt = xml) => (String(txt).match(new RegExp(`<${t}>([^<]*)</${t}>`)) || [])[1] || "";
  const ib = (String(xml).match(/<IBSCBS>([\s\S]*?)<\/IBSCBS>/) || [])[1] || "";
  const enviado = { cTribNac: g("cTribNac"), cTribMun: g("cTribMun"), cNBS: g("cNBS"), cst: g("CST", ib), cClassTrib: g("cClassTrib", ib), cIndOp: g("cIndOp", ib) };
  const r = { ...origem };
  for (const [k, v] of Object.entries(enviado)) {
    if (!r[k] || r[k].valor === v) continue;
    const t = tentativas.find((x) => x.retirado === k);
    r[k] = { valor: v, origem: v ? r[k].origem : "vazio", ...(r[k].configuracao !== undefined ? { configuracao: r[k].configuracao } : {}),
      retirado: { valor: r[k].valor, origem: r[k].origem, motivo: t?.motivoReenvio || "não foi na DPS enviada (veja as tentativas)" } };
  }
  return r;
}

/** Classificação que a DPS vai levar (mesma regra de montarDps), ou null se não for grupo completo. */
export function classificacaoEnviada(emp = {}, d = {}) {
  const { campos } = origemDaClassificacao(emp, d);
  return campos.cst.length === 3 && campos.cClassTrib.length === 6 ? campos : null;
}

/** Campos de IBS/CBS preenchidos pela metade (na nota ou na Configuração): nunca seguem. */
function preenchidoPelaMetade(emp, d) {
  const { campos: f } = origemDaClassificacao(emp, d);
  return (f.cst || f.cClassTrib || f.cIndOp) && !(f.cst.length === 3 && f.cClassTrib.length === 6);
}

/**
 * Confere o grupo IBS/CBS que vai na DPS. Devolve a lista de problemas (vazia = ok).
 * Cada item diz o que está errado em português simples; qualquer item impede a emissão.
 */
export function problemasDoGrupo(rt, { cNBS, competencia, tpAmb, cTribNac, regime, excecao }) {
  const p = [];
  const tab = DADOS.classTrib[rt.cClassTrib];
  if (!DADOS.cst[rt.cst]) p.push(`O CST ${rt.cst} não existe na tabela oficial de CST do IBS/CBS.`);
  if (!tab) p.push(`O cClassTrib ${rt.cClassTrib} não existe na tabela oficial de classificação tributária.`);
  else {
    if (tab.cst !== rt.cst) p.push(`O cClassTrib ${rt.cClassTrib} pertence ao CST ${tab.cst}, mas a nota está com CST ${rt.cst}.`);
    if (tab.nfse === false) p.push(`Pela tabela oficial, o cClassTrib ${rt.cClassTrib} não pode ser usado em NFS-e.`);
    // RN E0964/E0965 (Anexo I 1.02): o grupo de tributação regular (gTribRegular) é obrigatório para este cClassTrib, e o
    // EmiteJá não monta esse grupo. Não há confirmação que libere: a nota seria recusada.
    if (tab.exigeGrupoTributacaoRegular === true) p.push(`O cClassTrib ${rt.cClassTrib} exige o grupo de tributação regular (gTribRegular, regras E0965/E1584 do Emissor Nacional), que o EmiteJá ainda não monta. Esta classificação não pode ser emitida pelo EmiteJá.`);
  }
  const nbs = dig(cNBS);
  if (nbs.length !== 9) p.push("Com o grupo IBS/CBS, o código NBS do serviço (9 dígitos) é obrigatório (regra E0322 do Emissor Nacional).");
  else if (!nbsNoAnexoB(nbs)) p.push(msgNbsForaDoAnexoB(nbs));
  else if (tab) {
    let corr = classTribDoNbs(nbs, dig(cTribNac));
    if (corr?.foraDoItem && !excecao) corr = classTribDoNbs(nbs); // o bloqueio do NBS x serviço já sai à parte
    if (!corr) p.push(`O NBS ${nbs} não está no Anexo VIII nem na tabela da Calculadora da RFB: não dá para conferir se o cClassTrib ${rt.cClassTrib} vale para este serviço.`);
    else if (semReducaoNoNbs(corr, rt.cClassTrib, regime)) {
      if (Number(tpAmb) !== 2) p.push(`${msgSemReducao(nbs, corr)} Em produção o EmiteJá não envia até o teste confirmar o que o governo aceita.`);
    } else if (!corr.lista.includes(rt.cClassTrib)) p.push(corr.foraDoItem
      ? `O cClassTrib ${rt.cClassTrib} não vale com o NBS ${nbs} neste serviço: o Anexo VIII v1.02 não tem esse par, e sem ele só serve ${corr.lista.length ? `o ${corr.lista.join(", ")}` : "classificação que o anexo dê ao NBS em todos os itens dele (não há nenhuma)"}. Exceção de NBS não muda isso.`
      : corr.fonte === "anexo-viii"
      ? `Pela correlação oficial da NFS-e (Anexo VIII v1.02), o NBS ${nbs} só admite cClassTrib ${corr.lista.join(", ")}; a nota está com ${rt.cClassTrib}.`
      : `O NBS ${nbs} não está no Anexo VIII, e o validador da Calculadora da RFB não admite o cClassTrib ${rt.cClassTrib} para ele.`);
  }
  if (rt.cIndOp && !/^[0-9]{6}$/.test(rt.cIndOp)) p.push(`O indicador da operação (cIndOp) precisa ter 6 dígitos; está "${rt.cIndOp}".`);
  else if (imovelNaContabilidade(rt.cIndOp, cNBS, cTribNac)) p.push(MSG_IMOVEL_CONTABILIDADE);
  else if (rt.cIndOp) p.push(...conferirIndOp(rt.cIndOp, tpAmb).erros);
  if (!imovelNaContabilidade(rt.cIndOp, cNBS, cTribNac) && faltaImovel(rt.cIndOp, cTribNac) && Number(tpAmb) !== 2) p.push(msgImovel(rt.cIndOp));
  // Anexo I da DPS 1.02 (10/12/2026), regras E0860/E0859: cIndOp obrigatório se o cClassTrib exige o grupo IBS/CBS, proibido se não.
  if (tab?.exigeGrupoIbsCbs === true && !rt.cIndOp) p.push(`O cClassTrib ${rt.cClassTrib} tem tributação de IBS/CBS: o indicador da operação (cIndOp) é obrigatório (regra E0860 do Emissor Nacional).`);
  if (tab?.exigeGrupoIbsCbs === false && rt.cIndOp) p.push(`O cClassTrib ${rt.cClassTrib} não tem tributação de IBS/CBS: o indicador da operação (cIndOp) não pode ir na nota (regra E0859 do Emissor Nacional).`);
  if (String(competencia || "").slice(0, 7) < "2026-01") p.push("O grupo IBS/CBS só vale para competência a partir de 01/2026 (regra E0850 do Emissor Nacional).");
  return p;
}

// Empresa fora do DAS sem direito à redução: o Anexo VIII só relaciona ao NBS classificações com redução, mas o validador da
// Calculadora da RFB aceita também a tributação integral (000001; conferido em 22/12/2026 com o NBS 113022100).
const semReducaoNoNbs = (corr, c, regime) => c === "000001" && !!regime?.ibsFora && corr?.fonte === "anexo-viii" && corr.lista.length > 0 && !corr.lista.includes(c) && corr.lista.every(temReducao);
const msgSemReducao = (nbs, corr) => `O Anexo VIII v1.02 só relaciona ao NBS ${nbs} classificações com redução (${corr.lista.join(", ")}), e a nota vai com 000001 (tributação integral, sem redução).`;

// Regra E0932 (Anexo I da DPS 1.02): nestes cIndOp a nota precisa do grupo de imóvel, salvo nestes serviços. O EmiteJá não monta esse grupo.
const INDOP_IMOVEL = ["020101", "020201", "020202", "020301", "020401"];
const SERVICO_SEM_IMOVEL = ["070201", "070202", "070401", "070501", "070502", "070601", "070602", "070701", "070801", "071701", "071901"];
const faltaImovel = (cIndOp, cTribNac) => INDOP_IMOVEL.includes(cIndOp) && !SERVICO_SEM_IMOVEL.includes(dig(cTribNac));
const msgImovel = (c) => `O indicador da operação (cIndOp) ${c} é de serviço sobre bem imóvel e exige o grupo de dados do imóvel (regra E0932 do Emissor Nacional), que o EmiteJá não monta. Confira se o serviço é mesmo sobre um imóvel.`;

// Contabilidade com o cIndOp de serviço sobre imóvel: errado pela LC 214/2025 (art. 11, II x art. 11, X) e pelo Anexo VIII, que só relaciona
// 100301 ao item 17.19. Bloqueia nos dois ambientes, sem confirmação (a Produção Restrita autorizou notas assim: autorização não prova o código).
// Vale pelo NBS ou pelo código do serviço, para um NBS errado não abrir caminho. Fora da contabilidade o 020202 segue as próprias regras.
const imovelNaContabilidade = (cIndOp, cNBS, cTribNac) => cIndOp === "020202" && (dig(cNBS) === "113022100" || dig(cTribNac) === "171901");
const MSG_IMOVEL_CONTABILIDADE = "O indicador da operação (cIndOp) 020202 é de serviço prestado fisicamente sobre bem imóvel (LC 214/2025, art. 11, II) e não serve para contabilidade. Use 100301, o que o Anexo VIII v1.02 relaciona ao serviço contábil (item 17.19, NBS 113022100), e corrija em Configuração. O bloqueio vale no teste e na produção e não pode ser confirmado.";

/** Regra E0239: com cIndOp cujo local é o endereço do tomador, a nota precisa de CPF/CNPJ e endereço no país. Devolve o texto do que falta ou "". */
function faltaTomador(rt, toma) {
  if (DADOS.classTrib[rt.cClassTrib]?.exigeGrupoIbsCbs !== true || CINDOP.codigos[rt.cIndOp]?.local !== "Endereço do Tomador/Adquirente") return "";
  const t = toma || {}, falta = [[docValido(t.doc), "CPF ou CNPJ válido"], [dig(t.cMun).length === 7, "código IBGE da cidade"], [dig(t.cep).length === 8, "CEP"], [String(t.logradouro || "").trim(), "logradouro"], [String(t.numero || "").trim(), "número (se não houver, S/N)"], [String(t.bairro || "").trim(), "bairro"]].filter(([ok]) => !ok).map(([, n]) => n);
  return falta.length ? `Com o indicador da operação (cIndOp) ${rt.cIndOp}, o local do IBS/CBS é o endereço do tomador, e o Emissor Nacional recusa a nota sem esse endereço (regra E0239). Falta no tomador: ${falta.join(", ")}.` : "";
}

/**
 * NBS x serviço da nota (Anexo VIII): { erro, aviso } em texto. erro = incompatibilidade confirmada (bloqueia nos dois ambientes),
 * ou { excecao, divergencia } se o contador registrou exceção em vigor para o par (a nota só segue com confirmação);
 * aviso = o anexo não tem o item ou o NBS, então não dá para afirmar. Sem NBS ou sem serviço válido, nada aqui: outras regras cuidam.
 */
function conferirNbsDoServico(emp, cNBS, cTribNac) {
  const nbs = dig(cNBS), serv = dig(cTribNac);
  if (nbs.length !== 9 || serv.length !== 6) return {};
  const r = nbsDoServico(nbs, serv);
  const divergencia = incompatibilidadeNbs(nbs, serv);
  if (divergencia) {
    const { excecao, motivo } = excecaoNbs(emp, serv, nbs);
    return excecao ? { excecao, divergencia: `${divergencia} Segue por exceção justificada por ${excecao.responsavel} (${excecao.registro}) em ${dataBr(excecao.em.slice(0, 10))}: "${excecao.justificativa}"` } : { erro: `${divergencia} ${motivo}` };
  }
  if (r.situacao === "sem-correlacao") return { aviso: `O Anexo VIII v1.02 não permite conferir se o NBS ${nbs} combina com o serviço ${serv} (${r.item ? "o NBS" : "o item do serviço"} não está no anexo). Confira com o contador.` };
  return {};
}

const msgNbsForaDoAnexoB = (nbs) => `O NBS ${nbs} não existe na lista NBS do Anexo B v1.01 da NFS-e: o Emissor Nacional recusa (regra E0316). Use um NBS da lista oficial.`;

/**
 * cIndOp pelas tabelas oficiais (src/cindop.json): Anexo I v1.02 (10/12/2026), Anexo VII v1.03 (coluna indNFSe, citado
 * na regra E0901) e Anexo C v1.01, que divergem entre si. Fato apurado: em 17/12/2026 a Produção Restrita recusou o
 * cIndOp 030103 (DPS 17) com E0901 "código inexistente"; ele vale no Anexo I mas não está no Anexo VII. Então o Emissor
 * Nacional confere a existência pela lista do Anexo VII. Regra:
 * - fora do Anexo VII: bloqueia (E0901), mesmo que o Anexo I o dê como válido;
 * - no Anexo VII mas "não vale" no Anexo I (ex.: 020202): bloqueia em produção; no ambiente de teste (tpAmb 2) pede
 *   confirmação (na contabilidade o 020202 nem chega aqui: imovelNaContabilidade);
 * - no Anexo VII e fora do Anexo I (ex.: 020102): pede confirmação;
 * - no Anexo VII e válido no Anexo I: passa; aviso se o Anexo I diz que deixa de valer na data futura ainda sem data
 *   (shortcut: só a coluna atual decide; quando a data sair, usar a vigência na competência).
 * Devolve { erros, confirmar, avisos } (textos).
 */
export const RECUSA_APURADA_ANEXO_VII = "em 17/12/2026 a Produção Restrita recusou o cIndOp 030103, que só está no Anexo I, com E0901 (código inexistente)";
export function conferirIndOp(cIndOp, tpAmb) {
  const c = String(cIndOp || ""), a1 = Object.hasOwn(CINDOP.codigos, c) ? CINDOP.codigos[c] : null, a7 = CINDOP.anexoVII.includes(c);
  const r = { erros: [], confirmar: [], avisos: [] };
  if (!c) return r;
  if (!a7) r.erros.push(a1
    ? `O indicador da operação (cIndOp) ${c} não está na lista de NFS-e do Anexo VII v1.03, que é a que o Emissor Nacional usa: ${RECUSA_APURADA_ANEXO_VII}. O governo recusa (regra E0901), mesmo o Anexo I v1.02 dando o código como válido.`
    : `O indicador da operação (cIndOp) ${c} não existe nas tabelas oficiais de cIndOp da NFS-e (Anexo I v1.02 e Anexo VII v1.03): o Emissor Nacional recusa (regra E0901).`);
  else if (a1 && a1.atual !== "vale") {
    const txt = `O indicador da operação (cIndOp) ${c} está no Anexo VII v1.03, mas não vale no período atual pelo Anexo I v1.02 ("${CINDOP.fonte.principal.periodoAtual}": não vale). As tabelas oficiais divergem`;
    if (Number(tpAmb) === 2) r.confirmar.push(`${txt}. No ambiente de teste a nota pode sair com confirmação, para ver o que o governo responde (pode recusar com E0901).`);
    else r.erros.push(`${txt}; em produção o EmiteJá não envia até o teste confirmar qual vale (regra E0901).`);
  } else if (!a1) r.confirmar.push(`O indicador da operação (cIndOp) ${c} está no Anexo VII v1.03, mas não no Anexo I v1.02 da NFS-e. As tabelas oficiais divergem: o governo pode recusar (E0901). Confira com o contador.`);
  else if (a1.futuro !== "vale") r.avisos.push(`O cIndOp ${c} deixa de valer "${CINDOP.fonte.principal.periodoFuturo}" pelo Anexo I v1.02; a data ainda não foi publicada.`);
  return r;
}

/**
 * Decisão da emissão quanto ao IBS/CBS. emp: Configuração da empresa; d: dados da nota (com competencia AAAA-MM-DD).
 * Devolve { situacao, mensagens: [texto], pendencias: [código], obrigatorioDesde, regra, origem, divergeDaConfiguracao }.
 * - "bloquear": grupo obrigatório ausente, grupo pela metade ou com erro, ou obrigatoriedade indeterminada (código do
 *   serviço ausente ou inválido, sem grupo completo). Não emite de jeito nenhum.
 * - "confirmar": só emite com a confirmação explícita desta nota (chaveConfirmacao). pendencias: "sem-ibscbs" (grupo
 *   ausente onde ainda não é obrigatório), "sem-cindop" (grupo sem indicador da operação e a tabela não diz se o
 *   cClassTrib é tributado), "excecao-nbs" (NBS fora do item, com a exceção do contador em excecaoNbs), "sem-reducao" (000001 fora do Anexo VIII, só no teste), "sem-imovel" (cIndOp de imóvel, só no teste) ou "cindop-divergente" (cIndOp só no Anexo VII, ou no ambiente de teste no Anexo VII e "não vale" no Anexo I).
 * tpAmb: 2 = ambiente de teste; outro valor ou ausente = regras de produção (mais estritas).
 * - "ok": grupo completo e conferido.
 * avisos: o que não impede (cIndOp diferente do INDOP do Anexo VIII, NBS só na Calculadora, divergência entre anexos).
 */
export function decidirIbsCbs(emp = {}, d = {}, tpAmb) {
  const categoria = categoriaDaEmpresa(emp);
  const comp = String(d.competencia || agoraBelem().data).slice(0, 10); // sem competência a nota não sai (montarDps); aqui só para avisar
  const { desde, regra, fonte, indeterminado } = inicioObrigatoriedade({ categoria, cTribNac: d.cTribNac || emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  const { origem, campos, sujos } = origemDaClassificacao(emp, d);
  const daEmpresa = origemDaClassificacao(emp, {}).campos;
  const divergeDaConfiguracao = origem === "nota" && (campos.cst !== daEmpresa.cst || campos.cClassTrib !== daEmpresa.cClassTrib || campos.cIndOp !== daEmpresa.cIndOp);
  const base = { obrigatorioDesde: desde, regra, fonte, categoria, origem, divergeDaConfiguracao, pendencias: [], avisos: [] };
  const nbs = dig(d.cNBS || emp.cNBS), regime = regimeDaEmpresa(emp, comp);
  if (regime.pendencia) return { ...base, situacao: "bloquear", mensagens: [regime.pendencia] };
  if (nbs.length === 9 && !nbsNoAnexoB(nbs)) return { ...base, situacao: "bloquear", mensagens: [msgNbsForaDoAnexoB(nbs)] };
  const nbsServ = conferirNbsDoServico(emp, nbs, d.cTribNac || emp.cTribNac);
  if (nbsServ.erro) nbsServ.erro += dig(d.cNBS) ? " (NBS desta nota.)" : " (NBS da Configuração.)";
  if (nbsServ.aviso) base.avisos.push(nbsServ.aviso);
  const conf = [];
  if (nbsServ.excecao) { base.excecaoNbs = nbsServ.excecao; base.avisos.push(nbsServ.divergencia); conf.push(["excecao-nbs", nbsServ.divergencia]); }
  const confirmar = () => ({ ...base, situacao: "confirmar", pendencias: [...new Set(conf.map(([k]) => k))], mensagens: conf.map(([, t]) => t) });
  if (sujos.length)
    return { ...base, situacao: "bloquear", mensagens: [`IBS/CBS com caracteres que não são números ${origem === "nota" ? "nesta nota" : "na Configuração"}: ${sujos.join(", ")}. Corrija antes de emitir.`] };
  if (preenchidoPelaMetade(emp, d))
    return { ...base, situacao: "bloquear", mensagens: [`IBS/CBS preenchido pela metade ${origem === "nota" ? "nesta nota (a classificação da nota não é trocada pela da Configuração)" : "na Configuração"}: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Complete ou apague os dois.`] };
  const rt = classificacaoEnviada(emp, d);
  if (rt) {
    const p = problemasDoGrupo(rt, { cNBS: d.cNBS || emp.cNBS, competencia: comp, tpAmb, cTribNac: d.cTribNac || emp.cTribNac, regime, excecao: nbsServ.excecao });
    const direito = direitoReducao(emp, rt.cClassTrib, comp, regime), semToma = faltaTomador(imovelNaContabilidade(rt.cIndOp, nbs, d.cTribNac || emp.cTribNac) ? { ...rt, cIndOp: "100301" } : rt, d.toma);
    if (direito.exige && !direito.ok) p.push(direito.motivo);
    if (semToma) p.push(semToma);
    if (nbsServ.erro) p.push(nbsServ.erro);
    if (p.length) return { ...base, situacao: "bloquear", mensagens: p };
    const ind = conferirIndOp(rt.cIndOp, tpAmb), corr = classTribDoNbs(nbs, dig(d.cTribNac || emp.cTribNac));
    base.avisos.push(...ind.avisos);
    if (corr?.fonte === "calculadora") base.avisos.push(`O NBS ${nbs} não tem correlação no Anexo VIII v1.02; o cClassTrib ${rt.cClassTrib} foi conferido só no validador da Calculadora da RFB, que não confirma a correlação. Confira com o contador.`);
    if (rt.cIndOp && corr?.fonte === "anexo-viii" && corr.indop.length && !corr.indop.includes(rt.cIndOp))
      base.avisos.push(`O Anexo VIII v1.02 relaciona ao NBS ${nbs} o cIndOp ${corr.indop.join(", ")} (operação onerosa no país); a nota vai com ${rt.cIndOp}. Confira se a operação é não onerosa ou com o exterior.`);
    conf.push(...ind.confirmar.map((t) => ["cindop-divergente", t]));
    if (faltaImovel(rt.cIndOp, d.cTribNac || emp.cTribNac)) conf.push(["sem-imovel", `${msgImovel(rt.cIndOp)} No ambiente de teste a nota pode sair com confirmação.`]);
    if (semReducaoNoNbs(corr, rt.cClassTrib, regime)) conf.push(["sem-reducao", `${msgSemReducao(nbs, corr)} No ambiente de teste a nota pode sair com confirmação, para ver o que o governo responde.`]);
    // Sem cIndOp só chega aqui se a tabela não diz se o cClassTrib é tributado: aí a nota pede confirmação.
    if (!rt.cIndOp && DADOS.classTrib[rt.cClassTrib]?.exigeGrupoIbsCbs !== false) conf.push(["sem-cindop",
      `O grupo IBS/CBS vai sem o indicador da operação (cIndOp) e a tabela oficial não diz se o cClassTrib ${rt.cClassTrib} é tributado. Se for, o governo recusa (E0860). Confira com o contador.`]);
    return conf.length ? confirmar() : { ...base, situacao: "ok", mensagens: [] };
  }
  if (indeterminado) return { ...base, situacao: "bloquear", mensagens: [indeterminado] };
  if (nbsServ.erro) return { ...base, situacao: "bloquear", mensagens: [nbsServ.erro] };
  if (origem === "nota" && (daEmpresa.cst || daEmpresa.cClassTrib))
    return { ...base, situacao: "bloquear", mensagens: ["Esta nota está sem classificação IBS/CBS, mas a Configuração tem uma. O EmiteJá não escolhe entre as duas: preencha a classificação na nota ou emita sem ela por uma nota nova."] };
  if (comp >= desde)
    return { ...base, situacao: "bloquear", mensagens: [`A partir de ${dataBr(desde)} o grupo IBS/CBS é obrigatório nesta NFS-e (${regra}; ${fonte}). Preencha CST, cClassTrib e indicador da operação em Configuração antes de emitir.`] };
  conf.push(["sem-ibscbs", `Esta nota vai sair SEM o grupo IBS/CBS. Na competência ${comp.slice(5, 7)}/${comp.slice(0, 4)} ele ainda não é obrigatório para esta empresa e este serviço (obrigatório para fatos geradores a partir de ${dataBr(desde)}). Nota autorizada não quer dizer imposto em ordem: confira com o contador.`]);
  return confirmar();
}

/**
 * Chave da confirmação de UMA nota: muda se mudar qualquer dado da nota, a classificação da Configuração, o regime,
 * o código do serviço, a empresa ou o ambiente. A confirmação de uma nota não vale para outra nem para a mesma nota
 * depois de alterada.
 */
export function chaveConfirmacao(emp = {}, d = {}, tpAmb) {
  const ordenar = (v) => (Array.isArray(v) ? v.map(ordenar) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar(v[k])])) : v);
  const emp1 = { cnpj: dig(emp.cnpj), crt: emp.crt, opSimpNac: emp.opSimpNac, cTribNac: emp.cTribNac, cNBS: emp.cNBS, cstIbsCbs: emp.cstIbsCbs, cClassTrib: emp.cClassTrib, cIndOp: emp.cIndOp, plataformaDigital: emp.plataformaDigital === true,
    regIbsCbs: emp.regIbsCbs, regIbsCbsDesde: emp.regIbsCbsDesde, aConfirmar: emp.aConfirmar, sublimiteDesde: emp.sublimiteDesde, beneficios: emp.beneficios, excecoesNbs: emp.excecoesNbs };
  return crypto.createHash("sha256").update(JSON.stringify(ordenar({ emp: emp1, d, tpAmb: Number(tpAmb) }))).digest("hex").slice(0, 32);
}

/**
 * Avisos de Configuração incompleta para NFS-e, só do que se aplica à empresa. Nada de NF-e nem de retenções aqui.
 * Devolve [{ campo, nivel: "aviso" | "bloqueio", texto }]. "bloqueio" = a emissão vai parar por causa disso.
 * hoje: AAAA-MM-DD (para dizer se o IBS/CBS já é obrigatório).
 */
export function avisosConfiguracao(emp = {}, hoje = agoraBelem().data) {
  const a = [];
  const av = (campo, texto) => a.push({ campo, nivel: "aviso", texto });
  if (!dig(emp.fone)) av("fone", "Sem telefone: o campo sai em branco no quadro do prestador da NFS-e.");
  if (!String(emp.email || "").trim()) av("email", "Sem e-mail: o campo sai em branco no quadro do prestador da NFS-e.");
  if (dig(emp.cTribNac).length !== 6) av("cTribNac", "Sem código de tributação nacional: ele terá de vir da nota copiada ou ser digitado em cada nota.");
  if (!dig(emp.cTribMun)) av("cTribMun", "Sem código municipal: a nota mostra o nome nacional do serviço, e não o usado pela prefeitura (se a nota copiada não trouxer o código).");
  const categoria = categoriaDaEmpresa(emp), regime = regimeDaEmpresa(emp, hoje);
  if (regime.pendencia) a.push({ campo: "crt", nivel: "bloqueio", texto: regime.pendencia });
  const nbsServ = conferirNbsDoServico(emp, emp.cNBS, emp.cTribNac);
  if (nbsServ.erro) a.push({ campo: "cNBS", nivel: "bloqueio", texto: nbsServ.erro });
  if (nbsServ.aviso || nbsServ.divergencia) av("cNBS", nbsServ.aviso || nbsServ.divergencia);
  for (const f of faltasNfse(emp, hoje)) a.push({ campo: f.campo, nivel: "bloqueio", texto: `Falta preencher: ${f.nome}.` });
  const { desde, regra, indeterminado } = inicioObrigatoriedade({ categoria, cTribNac: emp.cTribNac, plataformaDigital: emp.plataformaDigital === true });
  if (preenchidoPelaMetade(emp, {})) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: "IBS/CBS preenchido pela metade: CST (3 dígitos) e cClassTrib (6 dígitos) vão juntos. Enquanto estiver assim, nenhuma NFS-e sai." });
  else {
    const rt = classificacaoEnviada(emp, {});
    if (rt) {
      for (const t of problemasDoGrupo(rt, { cNBS: emp.cNBS, competencia: hoje, cTribNac: emp.cTribNac, regime, excecao: nbsServ.excecao })) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: t });
      const direito = direitoReducao(emp, rt.cClassTrib, hoje, regime), corr = classTribDoNbs(dig(emp.cNBS), dig(emp.cTribNac));
      if (direito.exige && !direito.ok) a.push({ campo: "beneficio", nivel: "bloqueio", texto: direito.motivo });
      if (rt.cIndOp && corr?.fonte === "anexo-viii" && corr.indop.length && !corr.indop.includes(rt.cIndOp))
        av("cIndOp", `O indicador da operação (cIndOp) da Configuração é ${rt.cIndOp}, mas o Anexo VIII v1.02 relaciona ao NBS ${dig(emp.cNBS)} o ${corr.indop.join(", ")}. Confira e corrija se for o caso.`);
      if (!rt.cIndOp && DADOS.classTrib[rt.cClassTrib]?.exigeGrupoIbsCbs !== true) av("cIndOp", "Sem indicador da operação (cIndOp): cada NFS-e pede confirmação antes de sair, e o governo deduz sozinho o local de incidência do IBS.");
    } else if (indeterminado) av("ibsCbs", "Sem CST e cClassTrib do IBS/CBS e sem código nacional válido: a obrigatoriedade é decidida em cada nota, pelo código do serviço dela. Nota sem código válido não sai.");
    else if (hoje >= desde) a.push({ campo: "ibsCbs", nivel: "bloqueio", texto: `Sem CST e cClassTrib do IBS/CBS: obrigatórios desde ${dataBr(desde)} (${regra}). Enquanto faltar, a emissão fica bloqueada.` });
    else av("ibsCbs", `Sem CST e cClassTrib do IBS/CBS: até ${dataBr(desde)} a nota pode sair sem o grupo, com confirmação a cada emissão. Para fatos geradores a partir de ${dataBr(desde)} (${regra}), a emissão será bloqueada.`);
  }
  return a;
}
