// Prévia INFORMATIVA do IBS/CBS de uma NFS-e (etapa 6). Só para a tela e para a conferência da nota autorizada.
//
// O que esta prévia NÃO faz (de propósito):
// - não entra na DPS: o EmiteJá continua mandando só CST, cClassTrib e cIndOp; quem calcula é o Sistema Nacional;
// - não escolhe nem troca a classificação (CST/cClassTrib/cIndOp): usa a que a nota vai levar (da cópia ou da empresa);
// - não deduz classificação pelo CNPJ nem pelo NBS; a tabela lc214-dados.json só serve para conferir e avisar;
// - não calcula retenções (IRRF, CP, CSLL, PIS/COFINS) nem mexe nelas.
// Quando falta um dado, ou ele é incerto, ou depende do contador, a prévia diz isso em "pendencias" e não chuta valor.
//
// Fontes:
// - Base: LC 214/2025, art. 12 (valor da operação; § 2º, III descontos incondicionais; § 2º, V ISS e PIS/COFINS fora da
//   base de 2026 a 2032).
// - Alíquotas: vigência pela competência (ver ibscbs.js: art. 343 em 2026; arts. 344 e 347 em 2027/2028).
// - Redução e nome: percentuais pRedIBSUF / pRedIBSMun / pRedCBS e descrição do cClassTrib na Calculadora de Tributos
//   da RFB (versão em lc214-dados.json, tabelasRfb). O artigo da LC 214 vem da IT 2025.002 v1.60; quando a classificação é
//   nova ou mudou de texto, ele aparece como pendente de validação.
// - Simples com IBS/CBS dentro do DAS (regApIBSCBSSN 1): nada do regime regular se aplica, nem a redução do cClassTrib
//   (LC 214, art. 41, caput e § 2º; em 2026, art. 348, III, c). Na NFS-e, vIBSTot e vCBS não são informados nesse regime
//   (NT SE/CGNFS-e 009, item 2.4; Anexo VI v1.04.02); no híbrido (2), só o IBS segue o regime regular.
// - NBS x cClassTrib x cIndOp: Anexo VIII v1.02 (nbs-correlacao.js); NBS fora dele, validador da Calculadora (alternativa).
import DADOS from "./lc214-dados.json";
import { classTribDoNbs, nbsNoAnexoB } from "./nbs-correlacao.js";
import { aliquotasNaCompetencia, transicaoNaCompetencia } from "./ibscbs.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const r4 = (x) => Math.round((x + Number.EPSILON) * 10000) / 10000;
const num = (x) => (x === "" || x == null || !isFinite(Number(x)) ? null : Number(x));

// CSTs em que a conta é "alíquota da vigência menos a redução do cClassTrib". Nos outros (isenção, imunidade,
// suspensão, diferimento, monofásica, alíquota fixa, redução de base, ajustes...) a prévia não calcula.
const CST_CALCULA = new Set(["000", "010", "011", "200"]);

/** Classificação que a DPS vai levar: a da nota (cópia/substituição) ou a padrão da empresa. Mesma regra de montarDps. */
export function classificacaoDaNota(emp = {}, dados = {}) {
  if (dados.ibsCbs) return { cst: dig(dados.ibsCbs.cst), cClassTrib: dig(dados.ibsCbs.cClassTrib), cIndOp: dig(dados.ibsCbs.cIndOp), origem: "nota" };
  if (emp.cstIbsCbs && emp.cClassTrib) return { cst: dig(emp.cstIbsCbs), cClassTrib: dig(emp.cClassTrib), cIndOp: dig(emp.cIndOp), origem: "empresa" };
  return { cst: "", cClassTrib: "", cIndOp: "", origem: null };
}

/** Texto do regime quando o IBS e a CBS da empresa ficam no DAS (Simples puro e MEI); senão null. */
export function textoNoDas(regime, ano) {
  if (regime === "mei") return "MEI: o recolhimento é o valor fixo do DAS-MEI. Esta nota não gera IBS/CBS a pagar por fora, e a redução do cClassTrib não se aplica.";
  if (regime !== 1) return null;
  return "Simples Nacional sem opção pelo regime regular: o imposto é o do DAS, apurado no PGDAS. Esta nota não gera IBS/CBS a pagar por fora, e a redução do cClassTrib não se aplica. " +
    (ano <= 2026 ? "Em 2026, as alíquotas de teste (CBS 0,9% e IBS 0,1%) também não valem para o Simples (LC 214/2025, art. 348, III, c). "
      : "O IBS e a CBS desta empresa são a parte que já está dentro do DAS (LC 214/2025, art. 41, § 2º). ") +
    "Se a nota autorizada trouxer alíquota, redução ou valor de IBS/CBS calculado pelo Sistema Nacional, é informativo, não é valor devido.";
}

/**
 * Prévia do IBS/CBS.
 * entrada: { competencia (AAAA-MM ou AAAA-MM-DD), valor, descIncond?, classificacao {cst, cClassTrib, cIndOp, origem},
 *            nbs?, cTribNac? (com ele, a conferência é pelo par serviço x NBS), regime (1 Simples puro, 2 híbrido, 3 regular no Simples, "normal", "mei"), simples (true se optante ME/EPP/MEI), tpAmb,
 *            direito (o de direitoReducao: sem declaração válida, a prévia não calcula a redução),
 *            comoGoverno (só na conferência da nota autorizada: refaz a conta do regime regular que o Sistema Nacional põe na nota) }
 * Devolve { informativa: true, situacao: "completa"|"incompleta"|"sem-calculo"|"no-das", noDas: texto|null, ... } — nada daqui
 * vai para a DPS. No Simples puro não há alíquotas nem valores; no híbrido, "cbs" vem null (fica no DAS).
 */
export function previaIbsCbs(entrada = {}) {
  const pend = [], avisos = [];
  const falta = (campo, texto) => pend.push({ campo, tipo: "ausente", texto });
  const incerto = (campo, texto) => pend.push({ campo, tipo: "incerto", texto });
  const contador = (campo, texto) => pend.push({ campo, tipo: "contabil", texto });

  const comp = String(entrada.competencia || ""), ano = Number(comp.slice(0, 4)) || null;
  const regime = entrada.regime ?? null, noDas = textoNoDas(regime, ano);
  const puro = regime === 1 && !entrada.comoGoverno, cbsNoDas = regime === 2 && !entrada.comoGoverno;

  // ---------- classificação (só lida e conferida) ----------
  const cl = entrada.classificacao || {};
  const cst = dig(cl.cst), cClassTrib = dig(cl.cClassTrib), cIndOp = dig(cl.cIndOp);
  const tab = cClassTrib.length === 6 ? DADOS.classTrib[cClassTrib] : null;
  const classificacao = {
    cst, cClassTrib, cIndOp, origem: cl.origem || null,
    cstDescricao: DADOS.cst[cst] || "", descricao: tab?.nome || "", artigo: tab ? (tab.fundamentoPendente ? `LC 214/2025 (artigo pendente de validação: ${tab.fundamentoPendente})` : tab.lc214 && tab.lc214 !== "LC 214/2025" ? `LC 214/2025, ${tab.lc214}` : "LC 214/2025") : "",
    naTabela: !!tab, cstDaTabela: tab?.cst || "", admitidaPeloNbs: null,
    reducao: tab ? { ibsUf: tab.pRedIBSUF || 0, ibsMun: tab.pRedIBSMun || 0, cbs: tab.pRedCBS || 0 } : null,
  };
  if (cst.length !== 3 || cClassTrib.length !== 6) {
    falta("classificacao", "CST e cClassTrib não definidos (nem na nota, nem na configuração da empresa). A DPS vai sem o grupo IBS/CBS; a classificação é do contador.");
  } else {
    if (!tab) incerto("cClassTrib", `O cClassTrib ${cClassTrib} não está na tabela oficial carregada no EmiteJá. Sem a tabela não dá para saber a redução.`);
    else {
      if (tab.cst !== cst) avisos.push({ campo: "cst", tipo: "divergente", texto: `A tabela oficial liga o cClassTrib ${cClassTrib} ao CST ${tab.cst} (${DADOS.cst[tab.cst] || ""}), mas a nota vai com CST ${cst}. Confira com o contador.` });
      if (tab.nfse === false) avisos.push({ campo: "cClassTrib", tipo: "divergente", texto: `Pela tabela oficial o cClassTrib ${cClassTrib} não é usado em NFS-e.` });
    }
    if (!DADOS.cst[cst]) incerto("cst", `CST ${cst} não está na tabela oficial carregada no EmiteJá.`);
  }
  const direito = entrada.direito || { exige: false }, semDireito = direito.exige && !direito.ok;
  if (semDireito) avisos.push({ campo: "direito", tipo: "divergente", texto: direito.motivo });
  if (cIndOp.length !== 6) falta("cIndOp", "Indicador da operação (cIndOp) não definido. Ele ajuda o governo a achar o local de incidência; a DPS vai sem ele.");

  // NBS: só conferência (a tabela lista os cClassTrib admitidos para o serviço). Nunca escolhe pelo NBS.
  const nbs = dig(entrada.nbs);
  if (nbs.length === 9 && cClassTrib.length === 6) {
    const corr = nbsNoAnexoB(nbs) ? classTribDoNbs(nbs, dig(entrada.cTribNac)) : null;
    if (!nbsNoAnexoB(nbs)) avisos.push({ campo: "nbs", tipo: "divergente", texto: `O NBS ${nbs} não existe na lista NBS do Anexo B da NFS-e: o Emissor Nacional recusa (E0316).` });
    else if (!corr) incerto("nbs", `O NBS ${nbs} não está no Anexo VIII nem na tabela da Calculadora; não dá para conferir a combinação.`);
    else {
      classificacao.admitidaPeloNbs = corr.lista.includes(cClassTrib);
      classificacao.fonteNbs = corr.fonte;
      if (!classificacao.admitidaPeloNbs) avisos.push({ campo: "nbs", tipo: "divergente", texto: corr.fonte === "anexo-viii"
        ? `Pela correlação oficial (Anexo VIII v1.02), o NBS ${nbs} só admite cClassTrib ${corr.lista.join(", ") || "(nenhum)"}; a nota está com ${cClassTrib}. Confira com o contador; nada foi trocado.`
        : `O validador da Calculadora não admite o cClassTrib ${cClassTrib} para o NBS ${nbs}. Confira com o contador; nada foi trocado.` });
      else if (corr.fonte === "calculadora") incerto("nbs", `O NBS ${nbs} não tem correlação no Anexo VIII v1.02; a combinação foi conferida só no validador da Calculadora, que não confirma a correlação.`);
      if (cIndOp.length === 6 && corr.indop.length && !corr.indop.includes(cIndOp))
        avisos.push({ campo: "cIndOp", tipo: "informativo", texto: `O Anexo VIII v1.02 relaciona ao NBS ${nbs} o cIndOp ${corr.indop.join(", ")} (operação onerosa no país); a nota vai com ${cIndOp}.` });
    }
  } else if (cClassTrib.length === 6) incerto("nbs", nbs ? `NBS ${nbs} inválido (precisa de 9 dígitos): não dá para conferir se o cClassTrib combina com o serviço.` : "Sem NBS na nota: não dá para conferir se o cClassTrib combina com o serviço.");

  // ---------- competência e vigência ----------
  let vig = null;
  if (!/^\d{4}-\d{2}/.test(comp)) falta("competencia", "Competência não informada: as alíquotas dependem dela.");
  else if (!puro) {
    vig = aliquotasNaCompetencia(comp);
    if (!vig) incerto("competencia", transicaoNaCompetencia(comp) || `Não há alíquotas conhecidas para ${comp.slice(5, 7)}/${comp.slice(0, 4)} (dependem de resoluções que ainda não existem).`);
    else if (vig.cbsProvisoria && !cbsNoDas) incerto("aliquotaCbs", "CBS de 2028 provisória (10,4%, com a referência de 2027) até a resolução do Senado para 2028.");
  }

  // ---------- regime ----------
  if (regime === "mei") contador("regime", "MEI: a prévia não calcula IBS/CBS (recolhimento fixo no DAS-MEI).");
  else if (regime == null) incerto("regime", "Regime do IBS/CBS da empresa não identificado.");
  else if (vig && ano >= 2027 && regime === 1) incerto("regime", "Simples puro: a partir de 2027 o IBS/CBS está dentro do DAS. O destaque na NFS-e pode seguir outra conta; valor só para referência.");
  else if (cbsNoDas) avisos.push({ campo: "regime", tipo: "informativo", texto: "Simples híbrido: a CBS fica dentro do DAS, sem a redução do cClassTrib, e não é calculada aqui. Só o IBS segue o regime regular." });

  // ---------- base ----------
  const valor = num(entrada.valor);
  const desc = num(entrada.descIncond) || 0;
  const base = { valor, descIncond: desc, exclusoes: [], bc: null, fonte: "LC 214/2025, art. 12" };
  if (!(valor > 0)) falta("valor", "Valor do serviço não informado.");
  else {
    base.bc = r2(valor - desc);
    if (desc) base.exclusoes.push({ nome: "Desconto incondicionado", valor: desc, fonte: "LC 214/2025, art. 12, § 2º, III" });
    if (!entrada.simples) {
      // Fora do Simples o Sistema Nacional tira da base o ISS e o PIS/COFINS próprios (art. 12, § 2º, V). O ISS é apurado
      // pelo governo com a alíquota do município; a prévia não presume esse valor.
      incerto("base", "Empresa fora do Simples: o Sistema Nacional tira da base o ISS (e PIS/COFINS próprios, se houver), LC 214/2025, art. 12, § 2º, V. A prévia não desconta esses valores, então a base real deve ser menor.");
    }
  }

  // ---------- alíquotas e valores ----------
  const calcula = vig && valor > 0 && tab && CST_CALCULA.has(cst) && tab.cst === cst && regime !== "mei" && regime != null && !semDireito;
  if (!puro && tab && cst.length === 3 && !CST_CALCULA.has(cst)) contador("cst", `CST ${cst} (${DADOS.cst[cst] || "?"}): a prévia não calcula esse tratamento. O valor é o que o Sistema Nacional devolver; confirme com o contador.`);
  let aliquotas = null, valores = null;
  if (calcula) {
    const red = classificacao.reducao;
    const linha = (cheia, pRed) => ({ cheia, reducao: pRed, efetiva: r4(cheia * (1 - pRed / 100)) });
    aliquotas = { ibsUf: linha(vig.ibsUf, red.ibsUf), ibsMun: linha(vig.ibsMun, red.ibsMun), cbs: cbsNoDas ? null : linha(vig.cbs, red.cbs), fonte: vig.fonte, provisoria: !!vig.cbsProvisoria };
    const v = (a) => r2(base.bc * a.efetiva / 100);
    valores = { ibsUf: v(aliquotas.ibsUf), ibsMun: v(aliquotas.ibsMun), cbs: cbsNoDas ? null : v(aliquotas.cbs) };
    valores.ibs = r2(valores.ibsUf + valores.ibsMun);
    valores.total = r2(valores.ibs + (valores.cbs || 0));
  }

  if (!puro && entrada.tpAmb === 2 && (ano === 2026 || ano === 2027)) avisos.push({ campo: "ambiente", tipo: "informativo", texto: "Ambiente de teste: a Produção Restrita tem calculado com IBS 0,05% + 0,05% e CBS 11,2% (estimativa antiga de 2027) mesmo em competência de 2026. Diferença lá não é erro do EmiteJá." });

  // "Completa" só quando a conta foi feita E cada ponto da classificação foi conferido na tabela oficial, sem nenhuma
  // pendência (ausente, incerta ou do contador) nem divergência. Qualquer ponto não conferido rebaixa para "incompleta".
  // O cIndOp é conferido nas tabelas oficiais na emissão (ibscbs-regra.js); aqui só aparece como ressalva informativa.
  const conferencias = {
    cstCombina: !!tab && tab.cst === cst,
    usoEmNfse: !!tab && tab.nfse !== false,
    nbsAdmite: classificacao.admitidaPeloNbs === true,
    vigenciaDefinitiva: !!vig && !vig.cbsProvisoria,
    cIndOp: cIndOp.length === 6 ? "formato" : "ausente",
  };
  if (calcula && cIndOp.length === 6) avisos.push({ campo: "cIndOp", tipo: "informativo", texto: `cIndOp ${cIndOp}: define o local de incidência, não muda a conta. A existência e a validade do código são conferidas na emissão.` });
  const tudoConferido = conferencias.cstCombina && conferencias.usoEmNfse && conferencias.nbsAdmite && conferencias.vigenciaDefinitiva;
  const situacao = puro ? (pend.length || avisos.some((a) => a.tipo === "divergente") ? "incompleta" : "no-das") : !calcula ? "sem-calculo" : pend.length || avisos.some((a) => a.tipo === "divergente") || !tudoConferido ? "incompleta" : "completa";
  return {
    informativa: true,
    aviso: "Prévia informativa: não vai na DPS. " + (noDas ? "O valor devido é o do DAS." : "O valor oficial é o que o Sistema Nacional calcular na NFS-e."),
    situacao, regime, noDas, direito, competencia: comp.slice(0, 7), vigencia: vig ? { fonte: vig.fonte, provisoria: !!vig.cbsProvisoria } : null,
    classificacao, conferencias, base, aliquotas, valores, pendencias: pend, avisos,
  };
}

/**
 * Compara a prévia com o que o Sistema Nacional pôs na NFS-e autorizada. Só lista diferenças; não muda nada.
 * Diferença de alíquota no ambiente de teste é marcada como "ambiente", não como erro.
 */
export function compararComNfse(previa, nfseXml, { tpAmb } = {}) {
  const g = (xml, n) => { const m = String(xml || "").match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`)); return m ? m[1] : ""; };
  const t = (xml, n) => g(xml, n).trim();
  const inf = g(nfseXml, "infNFSe").replace(/<(?:\w+:)?DPS[\s>][\s\S]*<\/(?:\w+:)?DPS>/, "");
  const ib = g(inf, "IBSCBS");
  if (!ib || !previa?.valores) return null;
  const val = g(ib, "valores"), tot = g(ib, "totCIBS");
  const lido = {
    bc: num(t(val, "vBC")),
    pIBSUF: num(t(g(val, "uf"), "pIBSUF")), pIBSMun: num(t(g(val, "mun"), "pIBSMun")), pCBS: num(t(g(val, "fed"), "pCBS")),
    vIBSUF: num(t(g(tot, "gIBSUFTot"), "vIBSUF")), vIBSMun: num(t(g(tot, "gIBSMunTot"), "vIBSMun")), vCBS: num(t(g(tot, "gCBS"), "vCBS")),
  };
  const P = previa, prev = {
    bc: P.base.bc, pIBSUF: P.aliquotas.ibsUf.cheia, pIBSMun: P.aliquotas.ibsMun.cheia, pCBS: P.aliquotas.cbs.cheia,
    vIBSUF: P.valores.ibsUf, vIBSMun: P.valores.ibsMun, vCBS: P.valores.cbs,
  };
  const difs = [];
  for (const k of Object.keys(prev)) {
    if (lido[k] == null) continue;
    if (Math.abs(lido[k] - prev[k]) > (k.startsWith("v") ? 0.009 : 0.00001)) difs.push({ campo: k, previsto: prev[k], nota: lido[k] });
  }
  const aliqDif = difs.some((d) => d.campo.startsWith("p"));
  return { ok: !difs.length, diferencas: difs, causaProvavel: aliqDif && tpAmb === 2 ? "ambiente" : difs.length ? "conferir" : null };
}

// ---------- conferência de uma nota autorizada (tela Notas, etapa 7) ----------
const ROTULOS = { bc: "Base de cálculo", pIBSUF: "Alíquota IBS estadual", pIBSMun: "Alíquota IBS municipal", pCBS: "Alíquota CBS",
  vIBSUF: "Valor IBS estadual", vIBSMun: "Valor IBS municipal", vCBS: "Valor CBS" };

/** Dados que a prévia precisa, lidos da DPS que foi DENTRO da NFS-e autorizada (o que de fato foi enviado). Só leitura. */
export function entradaDaNfse(nfseXml) {
  const g = (xml, n) => { const m = String(xml || "").match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`)); return m ? m[1] : ""; };
  const t = (xml, n) => g(xml, n).trim();
  const dps = g(nfseXml, "infDPS"), ib = g(dps, "IBSCBS"), trib = g(g(ib, "valores"), "trib"), reg = g(g(dps, "prest"), "regTrib");
  const op = t(reg, "opSimpNac");
  const regime = op === "1" ? "normal" : op === "2" ? "mei" : op === "3" ? Number(t(reg, "regApIBSCBSSN") || 1) : null;
  return {
    competencia: t(dps, "dCompet"), valor: t(g(dps, "vServPrest"), "vServ"), descIncond: t(g(dps, "vDescCondIncond"), "vDescIncond"),
    classificacao: { cst: t(trib, "CST"), cClassTrib: t(trib, "cClassTrib"), cIndOp: t(ib, "cIndOp"), origem: "dps" },
    nbs: t(g(dps, "cServ"), "cNBS"), cTribNac: t(g(dps, "cServ"), "cTribNac"), regime, simples: op === "2" || op === "3", tpAmb: Number(t(dps, "tpAmb")) || undefined,
  };
}

/**
 * Prévia refeita com o que foi enviado na DPS e posta lado a lado com o que o Sistema Nacional calculou na nota.
 * Não grava nada. Devolve { previa, comparacao, campos: [{campo, rotulo, previsto, nota, igual}] } ou { previa, semIbsCbs: true }.
 */
export function conferirNotaAutorizada(nfseXml) {
  const e = entradaDaNfse(nfseXml);
  const previa = previaIbsCbs({ ...e, comoGoverno: true });
  const comparacao = compararComNfse(previa, nfseXml, { tpAmb: e.tpAmb });
  if (!comparacao) return { previa, comparacao: null, campos: [], semIbsCbs: !/<(?:\w+:)?totCIBS[\s>]/.test(String(nfseXml).replace(/<(?:\w+:)?DPS[\s>][\s\S]*<\/(?:\w+:)?DPS>/, "")) };
  const prev = { bc: previa.base.bc, pIBSUF: previa.aliquotas.ibsUf.cheia, pIBSMun: previa.aliquotas.ibsMun.cheia, pCBS: previa.aliquotas.cbs.cheia,
    vIBSUF: previa.valores.ibsUf, vIBSMun: previa.valores.ibsMun, vCBS: previa.valores.cbs };
  const lidos = lerIbsCbsDaNota(nfseXml);
  const campos = Object.keys(prev).map((k) => ({ campo: k, rotulo: ROTULOS[k], previsto: prev[k], nota: lidos[k],
    igual: lidos[k] == null ? null : !comparacao.diferencas.some((d) => d.campo === k) }));
  return { previa, comparacao, campos };
}

function lerIbsCbsDaNota(nfseXml) {
  const g = (xml, n) => { const m = String(xml || "").match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`)); return m ? m[1] : ""; };
  const t = (xml, n) => g(xml, n).trim();
  const inf = g(nfseXml, "infNFSe").replace(/<(?:\w+:)?DPS[\s>][\s\S]*<\/(?:\w+:)?DPS>/, "");
  const ib = g(inf, "IBSCBS"), val = g(ib, "valores"), tot = g(ib, "totCIBS");
  return { bc: num(t(val, "vBC")), pIBSUF: num(t(g(val, "uf"), "pIBSUF")), pIBSMun: num(t(g(val, "mun"), "pIBSMun")), pCBS: num(t(g(val, "fed"), "pCBS")),
    vIBSUF: num(t(g(tot, "gIBSUFTot"), "vIBSUF")), vIBSMun: num(t(g(tot, "gIBSMunTot"), "vIBSMun")), vCBS: num(t(g(tot, "gCBS"), "vCBS")) };
}
