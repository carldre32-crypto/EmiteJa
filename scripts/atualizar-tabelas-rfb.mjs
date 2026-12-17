// Atualiza src/lc214-dados.json com a versão em produção da Calculadora de Tributos da RFB (dados abertos oficiais):
// cClassTrib (nome/descrição, reduções, uso em NFS-e/NF-e, se exige o grupo IBS/CBS e o grupo de tributação regular)
// e, só para os NBS que NÃO estão no Anexo VIII (src/anexo-viii.json), os pares NBS x cClassTrib da Calculadora.
// Mantém o que vem do gerar-lc214.mjs (artigo da LC 214, trechos grifados do PDF). Rodar DEPOIS dele e do
// gerar-anexos-rtc.py.
//
// Uso: node scripts/atualizar-tabelas-rfb.mjs [AAAA-MM-DD]   (data de referência das vigências; padrão 2027-01-01)
// Atrás de proxy: NODE_USE_ENV_PROXY=1 node scripts/atualizar-tabelas-rfb.mjs
//
// NBS x cClassTrib: a fonte é o Anexo VIII v1.02 (correlação oficial da NFS-e). O endpoint de pares da Calculadora
// (nbs-aplicavel) só diz se a nomenclatura do cClassTrib admite o NBS (aceita 000001 para qualquer serviço), então
// só é usado como alternativa para NBS fora do Anexo VIII, conferindo cada par de cClassTrib de NFS-e com NBS.
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const ARQ = path.join(raiz, "src/lc214-dados.json");
const ANEXO_VIII = JSON.parse(fs.readFileSync(path.join(raiz, "src/anexo-viii.json"), "utf8"));
const API = "https://consumo.tributos.gov.br/servico/calcular-tributos-consumo/api/calculadora/dados-abertos";
const DATA = process.argv[2] || "2027-01-01";

async function get(p, tentativas = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(API + p);
      if (!r.ok) throw new Error(`HTTP ${r.status} em ${p}`);
      return await r.json();
    } catch (e) { if (i >= tentativas) throw e; await new Promise((ok) => setTimeout(ok, 1000 * i)); }
  }
}
async function emParalelo(itens, fn, n = 8) {
  const saida = new Array(itens.length); let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < itens.length) { const i = k++; saida[i] = await fn(itens[i]); } }));
  return saida;
}

const dados = JSON.parse(fs.readFileSync(ARQ, "utf8"));
const versao = await get("/versao");
const classes = await get(`/classificacoes-tributarias/cbs-ibs?data=${DATA}`);
const csts = await get(`/situacoes-tributarias/cbs-ibs?siglaDfe=NFSE&data=${DATA}`);
const cstDe = {};
for (const c of csts) for (const ct of c.classificacoesTributarias) cstDe[ct.codigo] = c.codigo;
const usa = (c, sigla) => c.tiposDfeClassificacao.some((t) => t.sigla === sigla);

// 1. cClassTrib
// Fundamento (artigo da LC 214, trecho do PDF) vem da IT 2025.002 v1.60 pelo gerar-lc214.mjs. Código novo ou com texto
// mudado na Calculadora fica marcado como pendente, sem inventar artigo, até conferir com a nota técnica nova.
let novos = 0;
const PENDENTE_NOVO = "classificação nova na Calculadora; o artigo da LC 214 ainda não foi conferido com a nota técnica (IT 2025.002) que a criou";
const PENDENTE_TEXTO = "o texto mudou na Calculadora; o artigo da LC 214 ligado a ela é o da IT 2025.002 v1.60 e ainda não foi reconferido";
for (const c of classes) {
  const t = dados.classTrib[c.codigo] || (novos++, dados.classTrib[c.codigo] = { cst: cstDe[c.codigo] || c.codigo.slice(0, 3), lc214: "LC 214/2025", fundamentoPendente: PENDENTE_NOVO });
  if (t.nome && t.nome.trim() !== c.descricao.trim() && !t.fundamentoPendente) t.fundamentoPendente = PENDENTE_TEXTO;
  Object.assign(t, { nome: c.descricao, descricao: c.descricao, pRedCBS: c.percentualReducaoCbs, pRedIBSUF: c.percentualReducaoIbsUf,
    pRedIBSMun: c.percentualReducaoIbsMun, nfse: usa(c, "NFS-e"), nfe: usa(c, "NF-e"), nomenclatura: c.nomenclatura });
}
const deNfse = classes.filter((c) => usa(c, "NFS-e")).map((c) => c.codigo);
// exigeGrupoIbsCbs = ind_gIBSCBS do Anexo I da DPS 1.02 (RN E0859/E0860: cIndOp proibido/obrigatório);
// exigeGrupoTributacaoRegular: RN E0964/E0965 (gTribRegular), grupo que o EmiteJá não monta.
const exige = await emParalelo(deNfse, (c) => get(`/classificacoes-tributarias/cbs-ibs/NFSE/${c}?data=${DATA}`));
deNfse.forEach((c, i) => Object.assign(dados.classTrib[c], { exigeGrupoIbsCbs: exige[i].exigeGrupoIbsCbs, exigeGrupoTributacaoRegular: exige[i].exigeGrupoTributacaoRegular }));

// 2. NBS fora do Anexo VIII: pares da Calculadora (alternativa; o Anexo VIII manda onde tem o NBS)
const todosNbs = (await get(`/nbs/lista?data=${DATA}`)).map((x) => x.codigo);
const semAnexo = todosNbs.filter((n) => !ANEXO_VIII.nbs[n]);
const comNbs = deNfse.filter((c) => /NBS/.test(dados.classTrib[c].nomenclatura));
const pares = semAnexo.flatMap((n) => comNbs.map((c) => [c, n]));
const validos = await emParalelo(pares, ([c, n]) =>
  get(`/classificacoes-tributarias/nbs-aplicavel?cClassTrib=${c}&nbs=${n}&dataOcorrenciaFatoGerador=${DATA}`).then((r) => r.valido === true));
const nbsCalc = Object.fromEntries(semAnexo.map((n) => [n, []]));
pares.forEach(([c, n], i) => { if (validos[i]) nbsCalc[n].push(c); });
delete dados.nbs; delete dados.nbsGerais;      // tabela antiga (V0059) e a união com "gerais" (errada): não usar
dados.nbsCalculadora = Object.fromEntries(Object.entries(nbsCalc).map(([k, v]) => [k, v.sort()]));

dados.tabelasRfb = { versaoDb: versao.versaoDb, dataVersaoDb: versao.dataVersaoDb, versaoApp: versao.versaoApp,
  descricao: versao.descricaoVersaoDb, dataReferencia: DATA, obtidoEm: new Date().toISOString().slice(0, 10), fonte: API };
fs.writeFileSync(ARQ, JSON.stringify(dados));
console.log(`${versao.versaoDb} (${versao.dataVersaoDb}): ${classes.length} cClassTrib (${novos} novos, ${deNfse.length} de NFS-e); ` +
  `NBS da Calculadora ${todosNbs.length}, ${semAnexo.length} fora do Anexo VIII conferidos par a par (${pares.length} pares)`);
