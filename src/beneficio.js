// Direito à redução de alíquota do IBS/CBS. O código (cClassTrib) só diz QUAL é a redução; se a empresa tem direito, quem
// declara é o contador, com responsável, período e os requisitos legais DAQUELA redução marcados um a um. CNAE, NBS e cClassTrib nunca bastam.
// Só vale para quem apura fora do DAS: no Simples puro e no MEI nenhuma redução é aplicada (LC 214/2025, art. 41, § 2º).
import DADOS from "./lc214-dados.json";
import { agoraBelem } from "./nfe.js";

const dataOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !isNaN(new Date(s + "T12:00:00Z")) && new Date(s + "T12:00:00Z").toISOString().slice(0, 10) === s;
const br = (s) => s.split("-").reverse().join("/");
function erro(msg) { return Object.assign(new Error(msg), { usuario: true }); }

const CLIENTE_PUBLICO = "O cliente é da administração pública direta, autarquia ou fundação pública";
const PROJETO_URBANO = { id: "projetoAprovado", texto: "O projeto de reabilitação urbana foi aprovado (arts. 160, 162 e 163)." };
const CLIENTE_PUBLICO_OU_CEBAS = "O cliente é da administração pública direta, autarquia ou fundação pública, ou entidade de saúde imune com CEBAS por serviços ao SUS";
const REGIME_PLANOS = { id: "regimeEspecifico", texto: "O IBS e a CBS são apurados pelo regime específico dos planos, com a base de cálculo do art. 235." };
const BEM_ACEITO_ZFM = "O bem não está entre os excluídos do regime (art. 441: armas, fumo, bebidas alcoólicas, automóveis de passageiros, combustíveis e perfumaria, com as exceções da lei) nem é de uso e consumo pessoal";
const ZONA_URBANA = { id: "zonaDelimitada", texto: "A zona histórica ou área crítica foi delimitada por lei municipal ou distrital (art. 158, caput)." };
/**
 * Requisitos legais de cada redução, lidos um a um no texto da LC 214/2025 com a LC 227/2026 (assets/lc214/lc214.pdf). Entram
 * todos os cClassTrib com redução da tabela oficial, de serviço ou de produto. Não existe requisito genérico: os que ficam fora
 * estão em SEM_REQUISITOS, com o motivo; não podem ser declarados, e a nota com eles não sai fora do DAS. Todos os itens valem
 * juntos; alternativa substitui todos.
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
  "200052": { fundamento: "LC 214/2025, art. 127, caput e § 1º, II", itens: [
    { id: "profissaoListada", texto: "O serviço é de uma das 18 profissões da lei: administrador, advogado, arquiteto e urbanista, assistente social, bibliotecário, biólogo, contabilista, economista, economista doméstico, profissional de educação física, engenheiro e agrônomo, estatístico, veterinário e zootecnista, museólogo, químico, relações públicas, técnico industrial ou técnico agrícola (caput, I a XVIII)." },
    { id: "sociosHabilitados", texto: "Os sócios têm habilitação profissional diretamente ligada aos objetivos da sociedade e são fiscalizados por conselho profissional (alínea a)." },
    { id: "semSocioPj", texto: "Nenhum sócio é pessoa jurídica (alínea b)." },
    { id: "naoSociaDePj", texto: "A empresa não é sócia de outra pessoa jurídica (alínea c)." },
    { id: "semOutraAtividade", texto: "A empresa não exerce atividade diferente das habilitações dos sócios (alínea d)." },
    { id: "prestadoPelosSocios", texto: "Os serviços da atividade-fim são prestados diretamente pelos sócios, com ou sem auxiliares e colaboradores (alínea e)." }],
    alternativa: { id: "educacaoFisica", texto: "Só serviço de educação física, por pessoa jurídica submetida à fiscalização do conselho (§ 3º). Substitui os itens acima." } },
  "011003": { fundamento: "LC 214/2025, art. 240", itens: [
    { id: "intermediacaoPlano", texto: "O serviço é de intermediação de planos de assistência à saúde (caput)." },
    { id: "planoDoRegime", texto: "O plano é de seguradora de saúde, administradora de benefícios, cooperativa ou outra operadora de planos de assistência à saúde (art. 234)." }] },
  "011001": { fundamento: "LC 214/2025, art. 236, com os arts. 234 a 242", itens: [
    { id: "planoFunerario", texto: "O serviço é de plano de assistência funerária (art. 236)." }, REGIME_PLANOS] },
  "011002": { fundamento: "LC 214/2025, art. 237, com os arts. 234 e 235", itens: [
    { id: "operadoraPlano", texto: "A empresa é seguradora de saúde, administradora de benefícios, cooperativa operadora, cooperativa de seguro saúde ou outra operadora de planos de assistência à saúde (art. 234)." }, REGIME_PLANOS] },
  "011005": { fundamento: "LC 214/2025, art. 243, com os arts. 234 a 242", itens: [
    { id: "planoAnimais", texto: "O serviço é de plano de assistência à saúde de animais domésticos (art. 243)." }, REGIME_PLANOS] },
  "200001": { fundamento: "LC 214/2025, art. 103", itens: [
    { id: "transporteZpe", texto: "O serviço é de transporte de bens: até a zona de processamento de exportação (ZPE), ou de bens exportados a partir dela (incisos I e II)." },
    { id: "bensZpe", texto: "Se o transporte é até a ZPE: os bens são máquinas e equipamentos para o ativo imobilizado, ou matérias-primas, produtos intermediários e embalagens, comprados por empresa autorizada a operar na ZPE (inciso I e arts. 99 e 100)." }] },
  "200002": { fundamento: "LC 214/2025, art. 110", itens: [
    { id: "bemEComprador", texto: "É trator, máquina ou implemento agrícola para produtor rural não contribuinte (inciso I e art. 164), ou veículo de transporte de carga para transportador autônomo pessoa física não contribuinte (inciso II e art. 169)." },
    { id: "listaRegulamento", texto: "O bem está na lista do regulamento (parágrafo único)." }] },
  "200003": { fundamento: "LC 214/2025, art. 125", itens: [
    { id: "produtoAnexoI", texto: "O produto está no Anexo I da lei (Cesta Básica Nacional), com o NCM da nota e a descrição do anexo (caput)." }] },
  "200004": { fundamento: "LC 214/2025, art. 144, I e § 1º", itens: [
    { id: "dispositivoAnexoXII", texto: "O dispositivo médico está no Anexo XII da lei, com o NCM da nota (inciso I)." },
    { id: "normaAnvisa", texto: "O dispositivo atende aos requisitos da norma da Anvisa (§ 1º)." }] },
  "200005": { fundamento: "LC 214/2025, art. 144, II e § 1º", itens: [
    { id: "dispositivoAnexoIV", texto: "O dispositivo médico está no Anexo IV da lei, com o NCM da nota (inciso II)." },
    { id: "clientePermitido", texto: CLIENTE_PUBLICO_OU_CEBAS + " (inciso II, a e b). Para outros clientes a redução é a de 60% do art. 131." },
    { id: "normaAnvisa", texto: "O dispositivo atende aos requisitos da norma da Anvisa (§ 1º)." }] },
  "200006": { fundamento: "LC 214/2025, art. 144, § 3º", itens: [
    { id: "emergenciaReconhecida", texto: "A emergência de saúde pública foi reconhecida pelo Poder Legislativo competente (§ 3º)." },
    { id: "atoConjunto", texto: "O dispositivo médico foi incluído por ato conjunto do Ministro da Fazenda e do Comitê Gestor do IBS (§ 3º)." },
    { id: "periodoLocal", texto: "A venda está dentro do período e da localidade da emergência (§ 3º)." }] },
  "200007": { fundamento: "LC 214/2025, art. 145, I e § 1º", itens: [
    { id: "dispositivoAnexoXIII", texto: "O dispositivo de acessibilidade está no Anexo XIII da lei, com o NCM da nota (inciso I)." },
    { id: "normaOrgao", texto: "O dispositivo atende aos requisitos da norma do órgão público competente (§ 1º)." }] },
  "200008": { fundamento: "LC 214/2025, art. 145, II e § 1º", itens: [
    { id: "dispositivoAnexoV", texto: "O dispositivo de acessibilidade está no Anexo V da lei, com o NCM da nota (inciso II)." },
    { id: "clientePermitido", texto: CLIENTE_PUBLICO_OU_CEBAS + " (inciso II, a e b). Para outros clientes a redução é a de 60% do art. 132." },
    { id: "normaOrgao", texto: "O dispositivo atende aos requisitos da norma do órgão público competente (§ 1º)." }] },
  "200009": { fundamento: "LC 214/2025, art. 146, caput e § 3º", itens: [
    { id: "registroAnvisa", texto: "O medicamento tem registro na Anvisa (caput)." },
    { id: "destinacao", texto: "Pelo registro sanitário, ele se destina a doenças raras ou negligenciadas, oncologia, diabetes, HIV/aids e outras IST, doenças cardiovasculares ou Programa Farmácia Popular ou equivalente (incisos I a VII)." },
    { id: "listaOficial", texto: "O medicamento está na lista divulgada por ato conjunto do Ministério da Fazenda e do Comitê Gestor do IBS (§ 3º)." }] },
  "200010": { fundamento: "LC 214/2025, art. 146, § 1º, I e II", itens: [
    { id: "registroAnvisa", texto: "O medicamento tem registro na Anvisa (§ 1º)." },
    { id: "clientePermitido", texto: CLIENTE_PUBLICO_OU_CEBAS + " (§ 1º, I e II)." }] },
  "200011": { fundamento: "LC 214/2025, art. 146, § 2º", itens: [
    { id: "composicaoAnexoVI", texto: "A composição para nutrição enteral ou parenteral, a composição especial ou a fórmula nutricional está no Anexo VI da lei, com o NCM da nota (§ 2º)." },
    { id: "clientePermitido", texto: CLIENTE_PUBLICO_OU_CEBAS + " (§ 2º)." }] },
  "200012": { fundamento: "LC 214/2025, art. 146, § 4º", itens: [
    { id: "emergenciaReconhecida", texto: "A emergência de saúde pública foi reconhecida pelo Poder Legislativo competente (§ 4º)." },
    { id: "atoConjunto", texto: "O medicamento ou a linha de cuidado foi incluído por ato conjunto dos Ministérios da Fazenda e da Saúde e do Comitê Gestor do IBS (§ 4º)." },
    { id: "periodo", texto: "A venda está dentro do período da emergência (§ 4º)." }] },
  "200053": { fundamento: "LC 214/2025, art. 146, § 1º, III, e § 3º", itens: [
    { id: "registroAnvisa", texto: "O medicamento tem registro na Anvisa (§ 1º)." },
    { id: "soroVacina", texto: "Ele é classificado como soro ou vacina pela regulamentação sanitária (§ 1º, III)." },
    { id: "listaOficial", texto: "O medicamento está na lista divulgada por ato conjunto do Ministério da Fazenda e do Comitê Gestor do IBS (§ 3º)." }] },
  "200013": { fundamento: "LC 214/2025, art. 147", itens: [
    { id: "produtoMenstrual", texto: "O produto é tampão higiênico, absorvente interno ou externo, calcinha absorvente ou coletor menstrual, no NCM 9619.00.00 (incisos I a III)." },
    { id: "normaAnvisa", texto: "O produto atende aos requisitos da norma da Anvisa (parágrafo único)." }] },
  "200014": { fundamento: "LC 214/2025, art. 148", itens: [
    { id: "produtoAnexoXV", texto: "O produto hortícola, a fruta ou o ovo está no Anexo XV da lei, com o NCM da nota (caput)." },
    { id: "apresentacao", texto: "O produto só passou pelas formas de apresentação aceitas: inteiro, cortado, ralado, descascado, lavado, embalado, fresco, resfriado, congelado ou misturado (parágrafo único)." }] },
  "200015": { fundamento: "LC 214/2025, arts. 149 a 153", itens: [
    { id: "automovelNacional", texto: "É automóvel de passageiros de fabricação nacional com pelo menos 4 portas, contando a do bagageiro (art. 149, caput)." },
    { id: "compradorPermitido", texto: "O comprador é motorista profissional autônomo com autorização do poder público, que vai usar o carro como táxi (inciso I), ou pessoa com deficiência ou com transtorno do espectro autista nos graus da lei (inciso II e art. 150)." },
    { id: "direitoReconhecido", texto: "O direito do comprador foi reconhecido antes pela administração tributária do estado dele e pela Receita Federal (art. 153)." },
    { id: "limiteTaxi", texto: "Se é taxista: o carro é elétrico, ou tem motor de até 2.000 cm³ e é flex, híbrido ou movido a combustível renovável (art. 149, § 2º, I)." },
    { id: "limitePcd", texto: "Se é pessoa com deficiência ou autista: há laudo de avaliação (art. 151), e o preço e o valor com benefício estão nos limites da lei, de R$ 200.000,00 e R$ 100.000,00, atualizados todo ano (art. 149, § 2º, II, e § 6º)." },
    { id: "intervalo", texto: "Passaram 2 anos (taxista) ou 3 anos (pessoa com deficiência ou autista) desde a última compra com a redução, salvo perda total, furto ou roubo (art. 152)." }] },
  "200017": { fundamento: "LC 214/2025, art. 212, § 2º, I, e § 3º, I", itens: [
    { id: "agenteOperador", texto: "A empresa é o agente operador do FGTS (§ 2º, I). Agentes financeiros e outros bancos têm alíquota própria (§ 3º, II)." },
    { id: "operacaoFgts", texto: "A operação é necessária à aplicação da Lei do FGTS, a Lei 8.036/1990 (§ 2º)." }] },
  "200018": { fundamento: "LC 214/2025, art. 223, § 4º", itens: [
    { id: "resseguroRetrocessao", texto: "A operação é de resseguro ou de retrocessão (§ 4º). Seguro comum não entra." }] },
  "200019": { fundamento: "LC 214/2025, art. 231, § 1º, II", itens: [
    { id: "servicoFinanceiroImportado", texto: "É importação de serviço financeiro do art. 182 (caput)." },
    { id: "importadorComCredito", texto: "O importador é contribuinte do regime regular e teria direito a crédito se comprasse o mesmo serviço no País (§ 1º, II)." },
    { id: "semCredito", texto: "O importador não toma crédito de IBS e CBS desta operação (§ 1º, II)." }] },
  "200020": { fundamento: "LC 214/2025, art. 271", itens: [
    { id: "cooperativaOptante", texto: "A cooperativa optou pelo regime específico no ano anterior ou no início das operações (caput e § 3º)." },
    { id: "atoCooperado", texto: "A operação é uma destas: associado fornece à sua cooperativa (inciso I); cooperativa fornece a associado do regime regular, inclusive serviço financeiro (inciso II e § 2º); ou entre cooperativas singulares, centrais, federações, confederações e seus bancos cooperativos (§ 1º, I)." }] },
  "200054": { fundamento: "LC 214/2025, art. 271, § 1º, II, e § 4º", itens: [
    { id: "cooperativaOptante", texto: "A empresa é cooperativa de produção agropecuária e optou pelo regime específico no ano anterior ou no início das operações (§ 1º, II, e § 3º)." },
    { id: "associadoForaDoRegular", texto: "É fornecimento de bem material a associado que não está no regime regular do IBS e da CBS (§ 1º, II)." },
    { id: "creditosAnulados", texto: "A cooperativa anulou os créditos que tomou sobre o bem fornecido (§ 1º, II)." },
    { id: "semDiferimento", texto: "O bem não é insumo agropecuário ou aquícola já com diferimento pelo art. 138 (§ 4º)." }] },
  "200022": { fundamento: "LC 214/2025, art. 445", itens: [
    { id: "origemForaZfm", texto: "A venda sai de fora da Zona Franca de Manaus, com bem material industrializado de origem nacional (caput)." },
    { id: "destinatarioHabilitado", texto: "O cliente é estabelecido na Zona Franca de Manaus, habilitado na Suframa e do regime regular ou do Simples Nacional (incisos I e II e art. 442)." },
    { id: "bemAceito", texto: BEM_ACEITO_ZFM + " (§ 1º)." },
    { id: "ingressoComprovado", texto: "A entrada do bem na Zona Franca de Manaus será comprovada no prazo do regulamento; sem isso o imposto é devido (§§ 3º e 4º)." }] },
  "200023": { fundamento: "LC 214/2025, art. 448", itens: [
    { id: "industriasIncentivadas", texto: "Quem vende e quem compra são indústrias incentivadas na Zona Franca de Manaus (caput)." },
    { id: "bemIntermediario", texto: "É bem material intermediário, ou a industrialização dele por encomenda, sobre o valor adicionado (caput e § 3º)." },
    { id: "entregaNaZfm", texto: "A entrega acontece dentro da Zona Franca de Manaus (caput)." },
    { id: "bemAceito", texto: BEM_ACEITO_ZFM + " (§ 1º)." }] },
  "200024": { fundamento: "LC 214/2025, art. 463", itens: [
    { id: "origemForaAlc", texto: "A venda sai de fora da área de livre comércio, com bem material industrializado de origem nacional (caput)." },
    { id: "destinatarioHabilitado", texto: "O cliente é estabelecido em área de livre comércio do art. 459 (Tabatinga, Guajará-Mirim, Boa Vista, Bonfim, Macapá, Santana, Brasiléia com Epitaciolândia ou Cruzeiro do Sul), habilitado na Suframa e do regime regular ou do Simples Nacional (incisos I e II e art. 460)." },
    { id: "bemAceito", texto: BEM_ACEITO_ZFM + " (§ 1º)." },
    { id: "ingressoComprovado", texto: "A entrada do bem na área de livre comércio será comprovada no prazo do regulamento; sem isso o imposto é devido (§§ 3º e 4º)." }] },
  "200030": { fundamento: "LC 214/2025, art. 131", itens: [
    { id: "dispositivoAnexoIV", texto: "O dispositivo médico está no Anexo IV da lei, com o NCM da nota (caput)." },
    { id: "regularizadoAnvisa", texto: "O dispositivo está regularizado na Anvisa (§ 1º)." }] },
  "200031": { fundamento: "LC 214/2025, art. 132", itens: [
    { id: "dispositivoAnexoV", texto: "O dispositivo de acessibilidade está no Anexo V da lei, com o NCM da nota (caput)." },
    { id: "normaOrgao", texto: "O dispositivo atende aos requisitos da norma do órgão público competente (§ 1º)." }] },
  "200032": { fundamento: "LC 214/2025, art. 133, caput e § 2º", itens: [
    { id: "registroOuManipulacao", texto: "O medicamento tem registro na Anvisa ou foi produzido por farmácia de manipulação (caput)." },
    { id: "naoEhAliquotaZero", texto: "O medicamento não está na alíquota zero do art. 146 (caput)." },
    { id: "compromissoCmed", texto: "Se é industrializado ou importado: a indústria ou o importador firmou o compromisso de ajustamento de conduta ou cumpre a sistemática da CMED (§ 2º)." }] },
  "200033": { fundamento: "LC 214/2025, art. 133, § 1º", itens: [
    { id: "composicaoAnexoVI", texto: "A composição para nutrição enteral ou parenteral, a composição especial ou a fórmula nutricional está no Anexo VI da lei, com o NCM da nota (§ 1º)." }] },
  "200034": { fundamento: "LC 214/2025, art. 135", itens: [
    { id: "alimentoAnexoVII", texto: "O alimento está no Anexo VII da lei, com o NCM da nota e a descrição do anexo (caput)." }] },
  "200035": { fundamento: "LC 214/2025, art. 136", itens: [
    { id: "produtoAnexoVIII", texto: "O produto de higiene pessoal ou limpeza está no Anexo VIII da lei, com o NCM da nota e a descrição do anexo (caput)." }] },
  "200036": { fundamento: "LC 214/2025, art. 137, caput e §§ 1º e 2º", itens: [
    { id: "produtoDoCampo", texto: "O produto é agropecuário, aquícola, pesqueiro, florestal ou extrativista vegetal (caput)." },
    { id: "inNatura", texto: "Está in natura: sem industrialização e sem embalagem de apresentação. Secagem, limpeza, debulha, descaroçamento, e congelamento, resfriamento ou acondicionamento só para transporte, armazenagem ou exposição são aceitos (§ 1º)." }] },
  "200047": { fundamento: "LC 214/2025, arts. 273 a 275", itens: [
    { id: "barRestaurante", texto: "A empresa é bar, restaurante ou lanchonete, e a venda é de alimentação ou de bebida não alcoólica preparada no local (art. 273, caput e § 1º)." },
    { id: "naoEhRefeicaoColetiva", texto: "Não é alimentação para pessoa jurídica sob contrato (NBS 1.0301.31.00, 1.0301.32.00 ou 1.0301.39.00) nem de empresa do CNAE 5620-1/01 (art. 273, § 2º, I)." },
    { id: "semRevendaEAlcool", texto: "O valor não inclui produto de terceiros vendido sem preparo no local nem bebida alcoólica (art. 273, § 2º, II e III)." }] },
  "200049": { fundamento: "LC 214/2025, art. 286, com o art. 284", itens: [
    { id: "intermunicipal", texto: "O transporte de passageiros é rodoviário, ferroviário ou hidroviário, intermunicipal ou interestadual (art. 286)." },
    { id: "coletivoIndividualizado", texto: "É acessível a toda a população, com cobrança individualizada (art. 284, § 1º, I). Fretamento não entra." },
    { id: "concessaoPublica", texto: "O serviço é prestado sob autorização, permissão ou concessão pública (art. 284, § 4º)." }] },
  "200050": { fundamento: "LC 214/2025, art. 287, com o art. 284", itens: [
    { id: "aereoRegional", texto: "O transporte aéreo doméstico, de passageiros ou de carga, tem origem ou destino na Amazônia Legal ou em cidade dos centros regionais definidos pelo IBGE (art. 284, § 1º, VIII)." },
    { id: "rotaOficial", texto: "A rota está no ato conjunto do Comitê Gestor do IBS e do Ministro da Fazenda (art. 284, § 3º)." }] },
  "410027": { fundamento: "LC 214/2025, arts. 79 e 80 (imunidade da exportação)", itens: [
    { id: "clienteExterior", texto: "O serviço ou bem imaterial é fornecido a residente ou domiciliado no exterior (art. 80, caput)." },
    { id: "consumoExterior", texto: "O consumo é no exterior: o local da operação não é no País ou, nos demais casos, quem compra e quem recebe são residentes ou domiciliados no exterior (art. 80, § 1º-A)." },
    { id: "soParcelaExterior", texto: "Se parte do serviço é no Brasil: só a parcela executada ou consumida no exterior vai como exportação (art. 80, § 5º)." }],
    alternativa: { id: "exportacaoEquiparada", texto: "Caso especial do art. 80, § 1º: serviço a residente no exterior sobre imóvel no exterior ou sobre bem móvel que entra no País só para o serviço e volta (inciso I), ou serviço da lista do inciso II ligado direta e exclusivamente à exportação de bens materiais (comissão de agente, frete, despacho, armazenagem e outros). Substitui os itens acima." } },
  "515001": { fundamento: "LC 214/2025, art. 138, §§ 1º a 3º", itens: [
    { id: "insumoAnexoIX", texto: "O bem ou serviço está no Anexo IX da lei (insumos agropecuários e aquícolas), com o NCM ou o NBS da nota (caput)." },
    { id: "registroMapa", texto: "O insumo tem registro no Ministério da Agricultura e Pecuária, quando o registro é exigido (§ 1º)." },
    { id: "clienteDoDiferimento", texto: "O cliente é contribuinte do regime regular, ou produtor rural não contribuinte que usa o insumo na produção de bem vendido a quem tem direito ao crédito presumido do art. 168 (§ 2º, I)." },
    { id: "parcelaProdutor", texto: "Se o cliente é produtor rural não contribuinte: o diferimento vai só sobre a parcela usada nessa produção (§ 3º)." }] },
};

/** Códigos com 100% ou outro percentual na tabela oficial que não têm o que declarar: { cClassTrib: motivo }. */
const AUTONOMO = "a tabela oficial não informa o artigo da LC 214 desta classificação, e ela é de autônomo (pessoa física), não de empresa. Falta a nota técnica que a criou.";
const SEM_REQUISITOS = {
  "200055": AUTONOMO,
  "200056": AUTONOMO,
  "410028": "é de pessoa física que não é contribuinte (art. 251, § 1º). Não serve para empresa.",
  "410029": "não é benefício: marca operação que só tem ICMS, sem IBS e CBS (art. 4º). A lei não dá requisitos para declarar.",
  "410030": "não é benefício: serve ao estorno de crédito por perda, roubo, furto ou extravio (art. 47, § 6º), não à venda.",
  "410031": "não é benefício: marca fornecimento anterior ao início da cobrança (art. 544). Quem define é a data, não uma declaração.",
};

/** O cClassTrib tem redução de alíquota na tabela oficial? */
export const temReducao = (c) => { const t = DADOS.classTrib[c]; return !!t && !!(t.pRedCBS || t.pRedIBSUF || t.pRedIBSMun); };

/** O que o contador precisa declarar para usar este cClassTrib: { fundamento, itens, alternativa, naoMapeado, motivo } ou null se não há redução. */
export function requisitosDe(c) {
  if (!temReducao(c)) return null;
  const r = REQUISITOS[c], art = DADOS.classTrib[c].lc214;
  return r ? { alternativa: null, naoMapeado: false, ...r } : { fundamento: art && art !== "LC 214/2025" ? `LC 214/2025, ${art}` : "LC 214/2025", itens: [], alternativa: null, naoMapeado: true, motivo: SEM_REQUISITOS[c] || "falta analisar esta classificação na lei." };
}
// Requisitos que são da empresa e não mudam de uma nota para outra. Todos os outros dependem do cliente, do produto ou da operação e
// são confirmados em cada nota: um requisito novo sem classificação cai no lado seguro (por nota).
const DA_EMPRESA = new Set(["ictOuFundacao", "objetoSocial", "condicoesImunidade", "instituicaoSuperior", "associacaoClube", "filiacaoDesporto", "socioBrasileiro", "sociosHabilitados", "semSocioPj",
  "naoSociaDePj", "semOutraAtividade", "operadoraPlano", "regimeEspecifico", "agenteOperador", "cooperativaOptante"]);
/** O que falta confirmar em cada nota que usa a redução desta declaração: [{ id, texto }], com o texto atual da lei. */
export function requisitosDaNota(d) {
  const { itens, alternativa } = requisitosDe(d.cClassTrib);
  const usados = alternativa && d.requisitos.some((r) => r.id === alternativa.id) ? [alternativa] : itens;
  return usados.filter((i) => !DA_EMPRESA.has(i.id)).map(({ id, texto }) => ({ id, texto }));
}
const msgNaoMapeado = (c) => `O direito ao cClassTrib ${c} (${requisitosDe(c).fundamento}) não pode ser declarado, e a nota com ele não sai fora do DAS. Motivo: ${requisitosDe(c).motivo}`;
/** Todos os cClassTrib com redução, na ordem da tabela oficial. */
export const comReducao = () => Object.keys(DADOS.classTrib).filter(temReducao).sort();

const UFS = "AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO";
/** CRC em qualquer escrita comum ("CRC-PA 012345/O-7", "1SP123456/O") no formato único "CRC-PA 012345/O-7", ou "" se não for um CRC. */
export function crcFormatado(s) {
  const m = String(s || "").toUpperCase().replace(/[.\s]/g, "").match(new RegExp(`^(?:CRC)?[-/]?\\d?(${UFS})[-/]?(\\d{4,6})(?:[-/]?([OPTSF])(?:[-/]?(\\d))?)?$`));
  return m && Number(m[2]) ? `CRC-${m[1]} ${m[2].padStart(6, "0")}${m[3] ? "/" + m[3] : ""}${m[4] ? "-" + m[4] : ""}` : "";
}

/** Último dia possível de uma declaração emitida em `em`: 12 meses depois (decisão do escritório, 23/12/2026; a lei não fixa prazo). */
export function limiteDaDeclaracao(em) {
  const d = new Date(agoraBelem(new Date(em)).data + "T12:00:00Z"); d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}
/** Vencimento de uma declaração gravada: o informado, nunca além dos 12 meses (as antigas podiam ter prazo maior; nada é regravado). */
export const vencimentoDe = (d) => (isNaN(Date.parse(d.em)) ? "" : [d.fim, limiteDaDeclaracao(d.em)].sort()[0]); // "" = sem data de emissão, não vale

/** Quem assina a declaração: nome completo e CRC, ou erro. */
export function contadorResponsavel(b) {
  const responsavel = String(b.responsavel || "").replace(/\s+/g, " ").trim().slice(0, 120), registro = crcFormatado(b.registro);
  if (responsavel.split(" ").filter((p) => /^\p{L}{2,}/u.test(p)).length < 2) throw erro("Informe o nome completo do contador responsável pela declaração (nome e sobrenome).");
  if (!registro) throw erro("Informe o CRC do contador responsável, com a UF e o número (ex.: CRC-PA 012345/O-7).");
  return { responsavel, registro };
}

/** Confere e monta a declaração a gravar. b: { cClassTrib, requisitos: {id: true}, responsavel, registro, inicio, fim }; por: usuário do computador. */
export function montarDeclaracao(b, por, agora = new Date()) {
  const c = String(b.cClassTrib || ""), req = requisitosDe(c);
  if (!req) throw erro(`O cClassTrib ${c || "(vazio)"} não tem redução de alíquota na tabela oficial: não há o que declarar.`);
  if (req.naoMapeado) throw erro(msgNaoMapeado(c));
  const m = b.requisitos || {}, falta = req.itens.filter((i) => m[i.id] !== true), alt = !!req.alternativa && m[req.alternativa.id] === true;
  if (falta.length && !alt) throw erro(`A redução não pode ser usada: falta confirmar ${falta.length} requisito(s) de ${req.fundamento}: ${falta.map((i) => i.texto).join(" ")}`);
  const contador = contadorResponsavel(b);
  if (!dataOk(b.inicio) || !dataOk(b.fim)) throw erro("Informe o início e o fim da validade da declaração.");
  if (b.fim < b.inicio) throw erro("O fim da validade da declaração é antes do início.");
  const limite = limiteDaDeclaracao(agora), hoje = agoraBelem(agora).data;
  if (b.fim > limite) throw erro(`A declaração vale no máximo 12 meses a partir da emissão: o vencimento pode ser até ${br(limite)}.`);
  if (b.fim < hoje) throw erro("O vencimento informado já passou: uma declaração vencida não fundamenta nenhuma redução.");
  // O texto de cada requisito vai junto: a declaração mostra o que foi confirmado mesmo se o programa mudar a redação depois.
  return { cClassTrib: c, fundamento: req.fundamento, requisitos: (alt ? [req.alternativa] : req.itens).map(({ id, texto }) => ({ id, texto })), ...contador, inicio: b.inicio, fim: b.fim, por, em: agora.toISOString() };
}

/** Declaração gravada na empresa para o cClassTrib (emp.beneficios é uma lista, um registro por cClassTrib) ou null. */
export const declaracaoDe = (emp, c) => (emp?.beneficios || []).find((d) => d.cClassTrib === c) || null;

/**
 * A empresa pode usar a redução deste cClassTrib na data (competência)? regime: o de regimeDaEmpresa. A declaração precisa cobrir a
 * competência E não ter vencido hoje: declaração vencida não fundamenta nota nova, nem de competência antiga.
 * { exige: false } = nada a declarar (sem redução, ou tributo todo no DAS). Senão { exige: true, ok, motivo, declaracao }.
 */
export function direitoReducao(emp, c, data, regime, hoje = agoraBelem().data) {
  if (!regime.ibsFora || !temReducao(c)) return { exige: false };
  if (requisitosDe(c).naoMapeado) return { exige: true, ok: false, motivo: msgNaoMapeado(c) };
  if (emp.beneficiosErro) return { exige: true, ok: false, motivo: emp.beneficiosErro };
  const d = declaracaoDe(emp, c), dia = String(data || "").slice(0, 10), nao = (motivo) => ({ exige: true, ok: false, motivo });
  const fund = requisitosDe(c).fundamento;
  if (!d) return nao(`O cClassTrib ${c} dá redução de alíquota, e não há declaração de que a empresa cumpre os requisitos (${fund}). O contador precisa declarar em Configuração, "Direito à redução". Sem o direito, use a classificação sem redução.`);
  const vence = vencimentoDe(d), renovar = "O contador precisa fazer uma nova declaração em Configuração; ela não é renovada sozinha.";
  if (!vence) return nao(`A declaração do direito à redução do cClassTrib ${c} não tem data de emissão e não vale. ${renovar}`);
  if (hoje > vence) return nao(`A declaração do direito à redução do cClassTrib ${c} venceu em ${br(vence)} e não fundamenta novas reduções. ${renovar}`);
  if (!dataOk(dia) || dia < d.inicio || dia > vence) return nao(`A declaração do direito à redução do cClassTrib ${c} vale de ${br(d.inicio)} a ${br(vence)}, e a competência da nota está fora desse período. ${renovar}`);
  const { itens, alternativa } = requisitosDe(c), tem = (i) => (d.requisitos || []).some((r) => r.id === i.id), faltam = itens.filter((i) => !tem(i));
  if (faltam.length && !(alternativa && tem(alternativa))) return nao(`A declaração do cClassTrib ${c} não confirma tudo o que a lei exige (${fund}). Falta: ${faltam.map((i) => i.texto).join(" ")} ${renovar}`);
  return { exige: true, ok: true, motivo: "", declaracao: { ...d, vence } };
}
