// Direito à redução de alíquota do IBS/CBS. O código (cClassTrib) só diz QUAL é a redução; se a empresa tem direito, quem
// declara é o contador, com responsável, período e os requisitos legais DAQUELA redução marcados um a um. CNAE, NBS e cClassTrib nunca bastam.
// Só vale para quem apura fora do DAS: no Simples puro e no MEI nenhuma redução é aplicada (LC 214/2025, art. 41, § 2º).
import DADOS from "./lc214-dados.json";

const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(new Date(s + "T12:00:00Z")) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;
const br = (s) => s.split("-").reverse().join("/");
function erro(msg) { return Object.assign(new Error(msg), { usuario: true }); }

const CLIENTE_PUBLICO = "O cliente é da administração pública direta, autarquia ou fundação pública";
const PROJETO_URBANO = { id: "projetoAprovado", texto: "O projeto de reabilitação urbana foi aprovado (arts. 160, 162 e 163)." };
const ZONA_URBANA = { id: "zonaDelimitada", texto: "A zona histórica ou área crítica foi delimitada por lei municipal ou distrital (art. 158, caput)." };
/**
 * Requisitos legais de cada redução, lidos um a um no texto da LC 214/2025 (assets/lc214/lc214.pdf). Entram os cClassTrib com
 * redução que o Anexo VIII v1.02 liga a algum NBS de NFS-e. Não existe requisito genérico: código que não está aqui não pode
 * ser declarado, e a nota com ele não sai fora do DAS. Todos os itens valem juntos; alternativa substitui todos.
 */
const REQUISITOS = {
  "200016": { fundamento: "LC 214/2025, art. 156", itens: [
    { id: "ictOuFundacao", texto: "A empresa é Instituição Científica, Tecnológica e de Inovação (ICT) sem fins lucrativos ou fundação de apoio credenciada na forma da lei (caput)." },
    { id: "servicoPesquisa", texto: "O serviço é de pesquisa e desenvolvimento (caput)." },
    { id: "clientePermitido", texto: CLIENTE_PUBLICO + ", ou contribuinte do regime regular do IBS e da CBS (incisos I e II)." },
    { id: "objetoSocial", texto: "Se for ICT: o estatuto inclui pesquisa básica ou aplicada, ou desenvolvimento de novos produtos, serviços ou processos (parágrafo único, I)." },
    { id: "condicoesImunidade", texto: "Se for ICT: ela cumpre as condições da imunidade do art. 9º, III e § 3º, com os requisitos do art. 14 do CTN (parágrafo único, II)." }] },
  "200021": { fundamento: "LC 214/2025, art. 285, I, e art. 284", itens: [
    { id: "ferroviarioHidroviario", texto: "O transporte de passageiros é ferroviário ou hidroviário, de caráter urbano, semiurbano ou metropolitano (art. 285)." },
    { id: "coletivoIndividualizado", texto: "É acessível a toda a população, com cobrança individualizada (art. 284, § 1º, I)." },
    { id: "precoPoderPublico", texto: "Os itinerários e os preços são fixados pelo poder público (art. 284, § 1º, VII)." },
    { id: "concessaoPublica", texto: "O serviço é prestado sob autorização, permissão ou concessão pública (art. 284, § 4º)." }] },
  "200025": { fundamento: "LC 214/2025, art. 308", itens: [
    { id: "instituicaoSuperior", texto: "A empresa é instituição privada de ensino superior (caput)." },
    { id: "adesaoProuni", texto: "A instituição está aderida e vinculada ao Prouni na data da operação (caput e § 2º)." },
    { id: "cursoAbrangido", texto: "A receita é de curso de graduação ou de curso sequencial de formação específica (§ 1º, I)." },
    { id: "ocupacaoBolsas", texto: "A redução é aplicada na proporção da ocupação efetiva das bolsas do Prouni (§ 1º, II)." }] },
  "200026": { fundamento: "LC 214/2025, art. 158, parágrafo único, e art. 162, VI", itens: [ZONA_URBANA, PROJETO_URBANO,
    { id: "locacaoNaZona", texto: "A operação é a locação de imóvel localizado na zona reabilitada (art. 162, VI)." },
    { id: "cincoAnosHabitese", texto: "A locação está dentro do prazo de 5 anos da expedição do habite-se (art. 162, VI)." }] },
  "200027": { fundamento: "LC 214/2025, art. 261, parágrafo único", itens: [
    { id: "locacaoImovel", texto: "A operação é locação, cessão onerosa ou arrendamento de bem imóvel, ou uma das equiparadas pelo art. 252, § 1º (servidão, cessão de uso ou de espaço, permissão de uso, direito de passagem)." },
    { id: "naoEhTemporada", texto: "Não é locação residencial de até 90 dias seguidos, que segue as regras da hotelaria (art. 253)." }] },
  "200028": { fundamento: "LC 214/2025, art. 129", itens: [
    { id: "servicoAnexoII", texto: "O serviço de educação está no Anexo II da lei, com o NBS da nota (caput)." },
    { id: "soContraprestacao", texto: "O valor é só a contraprestação desse serviço (parágrafo único, I)." },
    { id: "semOutrasOperacoes", texto: "A nota não inclui outras operações feitas na escola ou no estabelecimento (parágrafo único, II)." }] },
  "200029": { fundamento: "LC 214/2025, art. 130", itens: [
    { id: "servicoAnexoIII", texto: "O serviço de saúde está no Anexo III da lei, com o NBS da nota (caput)." }] },
  "200037": { fundamento: "LC 214/2025, art. 137, § 3º", itens: [
    { id: "vegetacaoNativa", texto: "O serviço ambiental é de conservação ou recuperação da vegetação nativa (§ 3º)." },
    { id: "legislacaoAmbiental", texto: "O serviço atende às definições e aos requisitos da legislação ambiental específica (§ 3º)." }] },
  "200038": { fundamento: "LC 214/2025, art. 138", itens: [
    { id: "insumoAnexoIX", texto: "O serviço está no Anexo IX da lei (insumos agropecuários e aquícolas), com o NBS da nota (caput)." },
    { id: "registroMapa", texto: "O insumo tem registro no Ministério da Agricultura e Pecuária, quando o registro é exigido (§ 1º)." }] },
  "200039": { fundamento: "LC 214/2025, art. 139", itens: [
    { id: "servicoAnexoX", texto: "O serviço está no Anexo X da lei, com o NBS da nota (caput)." },
    { id: "producaoAbrangida", texto: "Está ligado a uma das produções nacionais dos incisos I a VIII (teatro, circo, dança, shows, desfiles, eventos acadêmicos, feiras, exposições, programas, filmes ou obras de arte)." },
    { id: "conteudoBrasileiro", texto: "Se a produção é dos incisos I, II, III ou VII: foi realizada no País, com maioria de obras de autores brasileiros ou de intérpretes brasileiros (§ 1º)." },
    { id: "obraNacional", texto: "Se é obra cinematográfica ou videofonográfica: atende aos requisitos legais de obra audiovisual nacional (§ 2º). Se é obra de arte: foi produzida por artista brasileiro (§ 3º)." }] },
  "200040": { fundamento: "LC 214/2025, art. 140", itens: [
    { id: "clientePublico", texto: CLIENTE_PUBLICO + " (caput). Para outros clientes vale a alíquota padrão (parágrafo único)." },
    { id: "comunicacaoInstitucional", texto: "O serviço é de comunicação institucional: páginas e redes sociais do órgão, relações com a imprensa ou relações públicas (incisos I a III)." }] },
  "200041": { fundamento: "LC 214/2025, art. 141, I", itens: [
    { id: "educacaoDesportiva", texto: "O serviço é de educação desportiva, classificado no NBS 1.2205.12.00 (inciso I)." }] },
  "200042": { fundamento: "LC 214/2025, art. 141, II", itens: [
    { id: "associacaoClube", texto: "A empresa é associação ou clube esportivo (inciso II)." },
    { id: "filiacaoDesporto", texto: "Está filiada ao órgão estadual ou federal responsável pela coordenação dos desportos (inciso II)." },
    { id: "gestaoDesporto", texto: "A operação é de gestão e exploração do desporto, como ingressos, sócio-torcedor, cessão de direitos ou transferência de atletas (inciso II)." }] },
  "200043": { fundamento: "LC 214/2025, art. 142, I", itens: [
    { id: "clientePublico", texto: CLIENTE_PUBLICO + " (inciso I)." },
    { id: "servicoAnexoXI", texto: "O serviço é de soberania e segurança nacional, segurança da informação ou segurança cibernética e está no Anexo XI da lei, com o NBS da nota (inciso I)." }] },
  "200044": { fundamento: "LC 214/2025, art. 142, II", itens: [
    { id: "socioBrasileiro", texto: "A sociedade tem sócio brasileiro com pelo menos 20% do capital social (inciso II)." },
    { id: "desenvolvidoPelaSociedade", texto: "O serviço de segurança da informação ou cibernética é desenvolvido pela própria sociedade (inciso II)." },
    { id: "servicoAnexoXI", texto: "O serviço está no Anexo XI da lei, com o NBS da nota (inciso II)." }] },
  "200045": { fundamento: "LC 214/2025, arts. 158 e 162", itens: [ZONA_URBANA, PROJETO_URBANO,
    { id: "operacaoAbrangida", texto: "A operação é uma das listadas no art. 162, I a V (projetos, obras, reforma e restauração, serviços de engenharia, ou primeira venda em até 5 anos do habite-se)." },
    { id: "prazoDoProjeto", texto: "Se é serviço dos incisos I a IV: está dentro do prazo de conclusão previsto no projeto aprovado (art. 162, parágrafo único)." }] },
  "200046": { fundamento: "LC 214/2025, art. 261, caput", itens: [
    { id: "operacaoImovel", texto: "A operação com bem imóvel é uma das listadas no art. 252: alienação, direitos reais, administração, intermediação ou construção civil." },
    { id: "naoEhLocacao", texto: "Não é locação, cessão onerosa nem arrendamento, que têm classificação própria (art. 261, parágrafo único)." }] },
  "200048": { fundamento: "LC 214/2025, arts. 277 a 281", itens: [
    { id: "hotelariaOuParque", texto: "O serviço é de hotelaria (alojamento temporário, art. 278) ou de parque de diversão ou temático (art. 279)." },
    { id: "semAlimentacao", texto: "O valor não inclui venda de alimentação e bebidas, que segue o regime de bares e restaurantes (art. 280, parágrafo único)." }] },
  "200051": { fundamento: "LC 214/2025, art. 289", itens: [
    { id: "agenciaTurismo", texto: "A empresa é agência de turismo e o serviço é de intermediação de serviços turísticos (caput)." },
    { id: "repassesComDocumento", texto: "Os valores repassados aos fornecedores, quando deduzidos da base, têm documento da operação de agenciamento (inciso I)." }] },
  // Pessoa jurídica: art. 127, § 1º, II (cumulativos). § 3º (educação física): os §§ 1º e 2º não se aplicam.
  "200052": { fundamento: "LC 214/2025, art. 127, § 1º, II", itens: [
    { id: "sociosHabilitados", texto: "Os sócios têm habilitação profissional diretamente ligada aos objetivos da sociedade e são fiscalizados por conselho profissional (alínea a)." },
    { id: "semSocioPj", texto: "Nenhum sócio é pessoa jurídica (alínea b)." },
    { id: "naoSociaDePj", texto: "A empresa não é sócia de outra pessoa jurídica (alínea c)." },
    { id: "semOutraAtividade", texto: "A empresa não exerce atividade diferente das habilitações dos sócios (alínea d)." },
    { id: "prestadoPelosSocios", texto: "Os serviços da atividade-fim são prestados diretamente pelos sócios, com ou sem auxiliares e colaboradores (alínea e)." }],
    alternativa: { id: "educacaoFisica", texto: "Só serviço de educação física, por pessoa jurídica submetida à fiscalização do conselho (§ 3º). Substitui os cinco itens acima." } },
  "011003": { fundamento: "LC 214/2025, art. 240", itens: [
    { id: "intermediacaoPlano", texto: "O serviço é de intermediação de planos de assistência à saúde (caput)." },
    { id: "planoDoRegime", texto: "O plano é de seguradora de saúde, administradora de benefícios, cooperativa ou outra operadora de planos de assistência à saúde (art. 234)." }] },
};

/** O cClassTrib tem redução de alíquota na tabela oficial? */
export const temReducao = (c) => { const t = DADOS.classTrib[c]; return !!t && !!(t.pRedCBS || t.pRedIBSUF || t.pRedIBSMun); };

/** O que o contador precisa declarar para usar este cClassTrib: { fundamento, itens, alternativa, naoMapeado } ou null se não há redução. */
export function requisitosDe(c) {
  if (!temReducao(c)) return null;
  const r = REQUISITOS[c], art = DADOS.classTrib[c].lc214;
  return r ? { alternativa: null, naoMapeado: false, ...r } : { fundamento: art && art !== "LC 214/2025" ? `LC 214/2025, ${art}` : "LC 214/2025", itens: [], alternativa: null, naoMapeado: true };
}
const msgNaoMapeado = (c) => `O EmiteJá ainda não tem os requisitos legais da redução do cClassTrib ${c} (${requisitosDe(c).fundamento}). Sem eles, o direito não pode ser declarado e a nota com esta redução não sai fora do DAS.`;

const UFS = "AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO";
/** CRC em qualquer escrita comum ("CRC-PA 012345/O-7", "1SP123456/O") no formato único "CRC-PA 012345/O-7", ou "" se não for um CRC. */
export function crcFormatado(s) {
  const m = String(s || "").toUpperCase().replace(/[.\s]/g, "").match(new RegExp(`^(?:CRC)?[-/]?\\d?(${UFS})[-/]?(\\d{4,6})(?:[-/]?([OPTSF])(?:[-/]?(\\d))?)?$`));
  return m && Number(m[2]) ? `CRC-${m[1]} ${m[2].padStart(6, "0")}${m[3] ? "/" + m[3] : ""}${m[4] ? "-" + m[4] : ""}` : "";
}

/** Confere e monta a declaração a gravar. b: { cClassTrib, requisitos: {id: true}, responsavel, registro, inicio, fim }; por: usuário do computador. */
export function montarDeclaracao(b, por, agora = new Date()) {
  const c = String(b.cClassTrib || ""), req = requisitosDe(c);
  if (!req) throw erro(`O cClassTrib ${c || "(vazio)"} não tem redução de alíquota na tabela oficial: não há o que declarar.`);
  if (req.naoMapeado) throw erro(msgNaoMapeado(c));
  const m = b.requisitos || {}, falta = req.itens.filter((i) => m[i.id] !== true), alt = !!req.alternativa && m[req.alternativa.id] === true;
  if (falta.length && !alt) throw erro(`A redução não pode ser usada: falta confirmar ${falta.length} requisito(s) de ${req.fundamento}: ${falta.map((i) => i.texto).join(" ")}`);
  const responsavel = String(b.responsavel || "").replace(/\s+/g, " ").trim().slice(0, 120), registro = crcFormatado(b.registro);
  if (responsavel.split(" ").filter((p) => /^\p{L}{2,}/u.test(p)).length < 2) throw erro("Informe o nome completo do contador responsável pela declaração (nome e sobrenome).");
  if (!registro) throw erro("Informe o CRC do contador responsável, com a UF e o número (ex.: CRC-PA 012345/O-7).");
  if (!dataOk(b.inicio) || !dataOk(b.fim)) throw erro("Informe o início e o fim da validade da declaração.");
  if (b.fim < b.inicio) throw erro("O fim da validade da declaração é antes do início.");
  // O texto de cada requisito vai junto: a declaração mostra o que foi confirmado mesmo se o programa mudar a redação depois.
  return { cClassTrib: c, fundamento: req.fundamento, requisitos: (alt ? [req.alternativa] : req.itens).map(({ id, texto }) => ({ id, texto })), responsavel, registro, inicio: b.inicio, fim: b.fim, por, em: agora.toISOString() };
}

/** Declaração gravada na empresa para o cClassTrib (emp.beneficios é uma lista, um registro por cClassTrib) ou null. */
export const declaracaoDe = (emp, c) => (emp?.beneficios || []).find((d) => d.cClassTrib === c) || null;

/**
 * A empresa pode usar a redução deste cClassTrib na data? regime: o de regimeDaEmpresa.
 * { exige: false } = nada a declarar (sem redução, ou tributo todo no DAS). Senão { exige: true, ok, motivo, declaracao }.
 */
export function direitoReducao(emp, c, data, regime) {
  if (!regime.ibsFora || !temReducao(c)) return { exige: false };
  if (requisitosDe(c).naoMapeado) return { exige: true, ok: false, motivo: msgNaoMapeado(c) };
  if (emp.beneficiosErro) return { exige: true, ok: false, motivo: emp.beneficiosErro };
  const d = declaracaoDe(emp, c), dia = String(data || "").slice(0, 10), nao = (motivo) => ({ exige: true, ok: false, motivo });
  const fund = requisitosDe(c).fundamento;
  if (!d) return nao(`O cClassTrib ${c} dá redução de alíquota, e não há declaração de que a empresa cumpre os requisitos (${fund}). O contador precisa declarar em Configuração, "Direito à redução". Sem o direito, use a classificação sem redução.`);
  if (!dataOk(dia) || dia < d.inicio || dia > d.fim) return nao(`A declaração do direito à redução do cClassTrib ${c} vale de ${br(d.inicio)} a ${br(d.fim)}, e a competência da nota está fora desse período. O contador precisa renovar a declaração em Configuração.`);
  return { exige: true, ok: true, motivo: "", declaracao: d };
}
