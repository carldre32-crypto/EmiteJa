// Direito à redução de alíquota do IBS/CBS. O código (cClassTrib) só diz QUAL é a redução; se a empresa tem direito, quem
// declara é o contador, com responsável, período e requisitos marcados um a um. CNAE, NBS e cClassTrib nunca bastam.
// Só vale para quem apura fora do DAS: no Simples puro e no MEI nenhuma redução é aplicada (LC 214/2025, art. 41, § 2º).
import DADOS from "./lc214-dados.json";

const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(new Date(s + "T12:00:00Z")) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;
const br = (s) => s.split("-").reverse().join("/");
function erro(msg) { return Object.assign(new Error(msg), { usuario: true }); }

// LC 214/2025, art. 127, § 1º, II (cumulativos) e § 3º (educação física: os §§ 1º e 2º não se aplicam).
const ART_127 = [
  { id: "sociosHabilitados", texto: "Os sócios têm habilitação profissional diretamente ligada aos objetivos da sociedade e são fiscalizados por conselho profissional (alínea a)." },
  { id: "semSocioPj", texto: "Nenhum sócio é pessoa jurídica (alínea b)." },
  { id: "naoSociaDePj", texto: "A empresa não é sócia de outra pessoa jurídica (alínea c)." },
  { id: "semOutraAtividade", texto: "A empresa não exerce atividade diferente das habilitações dos sócios (alínea d)." },
  { id: "prestadoPelosSocios", texto: "Os serviços da atividade-fim são prestados diretamente pelos sócios, com ou sem auxiliares e colaboradores (alínea e)." },
];
const EDUCACAO_FISICA = { id: "educacaoFisica", texto: "Só serviço de educação física, por pessoa jurídica submetida à fiscalização do conselho (§ 3º). Substitui os cinco itens acima." };

/** O cClassTrib tem redução de alíquota na tabela oficial? */
export const temReducao = (c) => { const t = DADOS.classTrib[c]; return !!t && !!(t.pRedCBS || t.pRedIBSUF || t.pRedIBSMun); };

/** O que o contador precisa declarar para usar este cClassTrib: { fundamento, itens, alternativa } ou null se não há redução. */
export function requisitosDe(c) {
  if (!temReducao(c)) return null;
  if (c === "200052") return { fundamento: "LC 214/2025, art. 127, § 1º, II", itens: ART_127, alternativa: EDUCACAO_FISICA };
  const t = DADOS.classTrib[c], art = t.lc214 && t.lc214 !== "LC 214/2025" ? `LC 214/2025, ${t.lc214}` : "LC 214/2025 (confirme o artigo)";
  return { fundamento: art, itens: [{ id: "requisitosLegais", texto: `Li o fundamento (${art}) e a empresa e o serviço cumprem todos os requisitos de: ${t.nome.replace(/\.+$/, "")}.` }], alternativa: null };
}

/** Confere e monta a declaração a gravar. b: { cClassTrib, requisitos: {id: true}, responsavel, registro, inicio, fim }; por: usuário do computador. */
export function montarDeclaracao(b, por, agora = new Date()) {
  const c = String(b.cClassTrib || ""), req = requisitosDe(c);
  if (!req) throw erro(`O cClassTrib ${c || "(vazio)"} não tem redução de alíquota na tabela oficial: não há o que declarar.`);
  const m = b.requisitos || {}, falta = req.itens.filter((i) => m[i.id] !== true), alt = !!req.alternativa && m[req.alternativa.id] === true;
  if (falta.length && !alt) throw erro(`A redução não pode ser usada: falta confirmar ${falta.length} requisito(s) de ${req.fundamento}: ${falta.map((i) => i.texto).join(" ")}`);
  const responsavel = String(b.responsavel || "").trim().slice(0, 120), registro = String(b.registro || "").trim().slice(0, 40);
  if (responsavel.length < 3) throw erro("Informe o nome do contador responsável pela declaração.");
  if (!dataOk(b.inicio) || !dataOk(b.fim)) throw erro("Informe o início e o fim da validade da declaração.");
  if (b.fim < b.inicio) throw erro("O fim da validade da declaração é antes do início.");
  return { cClassTrib: c, fundamento: req.fundamento, requisitos: alt ? [req.alternativa.id] : req.itens.map((i) => i.id), responsavel, ...(registro ? { registro } : {}), inicio: b.inicio, fim: b.fim, por, em: agora.toISOString() };
}

/** Declaração gravada na empresa para o cClassTrib (emp.beneficios é uma lista, um registro por cClassTrib) ou null. */
export const declaracaoDe = (emp, c) => (emp?.beneficios || []).find((d) => d.cClassTrib === c) || null;

/**
 * A empresa pode usar a redução deste cClassTrib na data? regime: o de regimeDaEmpresa.
 * { exige: false } = nada a declarar (sem redução, ou tributo todo no DAS). Senão { exige: true, ok, motivo, declaracao }.
 */
export function direitoReducao(emp, c, data, regime) {
  if (!regime.ibsFora || !temReducao(c)) return { exige: false };
  const d = declaracaoDe(emp, c), dia = String(data || "").slice(0, 10), nao = (motivo) => ({ exige: true, ok: false, motivo });
  const fund = requisitosDe(c).fundamento;
  if (!d) return nao(`O cClassTrib ${c} dá redução de alíquota, e não há declaração de que a empresa cumpre os requisitos (${fund}). O contador precisa declarar em Configuração, "Direito à redução". Sem o direito, use a classificação sem redução.`);
  if (!dataOk(dia) || dia < d.inicio || dia > d.fim) return nao(`A declaração do direito à redução do cClassTrib ${c} vale de ${br(d.inicio)} a ${br(d.fim)}, e a competência da nota está fora desse período. O contador precisa renovar a declaração em Configuração.`);
  return { exige: true, ok: true, motivo: "", declaracao: d };
}
