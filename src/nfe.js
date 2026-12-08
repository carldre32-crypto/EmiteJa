// Monta o XML da NF-e (modelo 55, layout 4.00) a partir dos dados do formulário.

export const NOME_HOMOLOGACAO = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const UF_CODIGO = { RO:11,AC:12,AM:13,RR:14,PA:15,AP:16,TO:17,MA:21,PI:22,CE:23,RN:24,PB:25,PE:26,AL:27,SE:28,BA:29,MG:31,ES:32,RJ:33,SP:35,PR:41,SC:42,RS:43,MS:50,MT:51,GO:52,DF:53 };

export function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
// Texto livre: tira quebras de linha e espaços duplos, que a SEFAZ rejeita.
const txt = (s, max = 60) => esc(String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max));
const dig = (s) => String(s ?? "").replace(/\D/g, "");
// CPF ou CNPJ só com letras e números: o CNPJ alfanumérico (a partir de 07/2026) tem letras nas 12 primeiras posições.
export const docId = (s) => String(s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
// Dígitos verificadores do CNPJ (o mesmo cálculo serve para o alfanumérico: cada caractere vale código ASCII - 48).
function dvCnpj(base) {
  const calc = (s) => { let t = 0, p = s.length - 7; for (const ch of s) { t += (ch.charCodeAt(0) - 48) * p; p = p === 2 ? 9 : p - 1; } const r = t % 11; return r < 2 ? 0 : 11 - r; };
  const d1 = calc(base); return `${d1}${calc(base + d1)}`;
}
export const cnpjValido = (s) => { const d = docId(s); return /^[0-9A-Z]{12}[0-9]{2}$/.test(d) && dvCnpj(d.slice(0, 12)) === d.slice(12); };
export const docValido = (s) => { const d = docId(s); return /^[0-9]{11}$/.test(d) || cnpjValido(d); };
const n2 = (v) => Number(v).toFixed(2);
const n4 = (v) => Number(v).toFixed(4);
const r2 = (v) => Math.round(Number(v) * 100) / 100;
const tag = (nome, valor) => (valor === undefined || valor === null || valor === "" ? "" : `<${nome}>${valor}</${nome}>`);

export function codigoUF(uf) {
  const c = UF_CODIGO[String(uf || "").toUpperCase()];
  if (!c) throw new Error(`UF inválida: ${uf}`);
  return c;
}

export function dvChave(chave43) {
  let peso = 2, soma = 0;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += (chave43.charCodeAt(i) - 48) * peso; // letras do CNPJ alfanumérico valem código ASCII - 48
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

// Data e hora no fuso de Belém (UTC-03:00, sem horário de verão).
export function agoraBelem(d = new Date()) {
  const b = new Date(d.getTime() - 3 * 3600e3);
  const p = (x) => String(x).padStart(2, "0");
  const data = `${b.getUTCFullYear()}-${p(b.getUTCMonth() + 1)}-${p(b.getUTCDate())}`;
  return {
    iso: `${data}T${p(b.getUTCHours())}:${p(b.getUTCMinutes())}:${p(b.getUTCSeconds())}-03:00`,
    aamm: `${String(b.getUTCFullYear()).slice(2)}${p(b.getUTCMonth() + 1)}`,
    data,
  };
}

function erro(msg) { const e = new Error(msg); e.usuario = true; return e; }

function validar(emp, d) {
  const faltas = [];
  if (!cnpjValido(emp.cnpj)) faltas.push("CNPJ da empresa");
  if (!dig(emp.ie)) faltas.push("inscrição estadual da empresa");
  if (!emp.razao) faltas.push("razão social da empresa");
  for (const k of ["logradouro", "numero", "bairro", "cep"]) if (!emp[k]) faltas.push(`${k} da empresa`);
  if (!docValido(d.dest?.doc)) faltas.push("CPF ou CNPJ do cliente");
  if (!d.dest?.nome) faltas.push("nome do cliente");
  for (const k of ["logradouro", "numero", "bairro", "municipio", "uf"]) if (!d.dest?.[k]) faltas.push(`${k} do cliente`);
  if (dig(d.dest?.cMun).length !== 7) faltas.push("código IBGE do município do cliente (preencha o CEP)");
  if (!Array.isArray(d.itens) || !d.itens.length) faltas.push("ao menos um produto");
  (d.itens || []).forEach((it, i) => {
    if (!it.descricao) faltas.push(`descrição do produto ${i + 1}`);
    if (dig(it.ncm).length !== 8) faltas.push(`NCM do produto ${i + 1} (8 dígitos)`);
    if (!(Number(it.qtd) > 0) || !(Number(it.vu) > 0)) faltas.push(`quantidade e valor do produto ${i + 1}`);
  });
  if (faltas.length) throw erro("Falta preencher: " + faltas.join(", ") + ".");
}

function icmsXml(emp, it, crt) {
  const orig = it.origem ?? 0;
  if (crt === 1 || crt === 2 || crt === 4) {
    const csosn = String(it.csosn || emp.csosn || "102");
    if (!["102", "103", "300", "400"].includes(csosn)) throw erro(`CSOSN ${csosn} ainda não é suportado. Use 102, 103, 300 ou 400.`);
    return { xml: `<ICMS><ICMSSN102><orig>${orig}</orig><CSOSN>${csosn}</CSOSN></ICMSSN102></ICMS>`, vBC: 0, vICMS: 0 };
  }
  const cst = String(it.cstIcms || emp.cstIcms || "00");
  if (cst === "00") {
    const p = Number(it.aliqIcms ?? emp.aliqIcms);
    if (!(p >= 0)) throw erro("Informe a alíquota de ICMS.");
    const vBC = r2(it.vProd), vICMS = r2(vBC * p / 100);
    return { xml: `<ICMS><ICMS00><orig>${orig}</orig><CST>00</CST><modBC>3</modBC><vBC>${n2(vBC)}</vBC><pICMS>${n4(p)}</pICMS><vICMS>${n2(vICMS)}</vICMS></ICMS00></ICMS>`, vBC, vICMS };
  }
  if (["40", "41", "50"].includes(cst)) return { xml: `<ICMS><ICMS40><orig>${orig}</orig><CST>${cst}</CST></ICMS40></ICMS>`, vBC: 0, vICMS: 0 };
  throw erro(`CST de ICMS ${cst} ainda não é suportado. Use 00, 40, 41 ou 50.`);
}

function pisCofinsXml(grupo, cst, aliq, vProd) {
  const G = grupo; // "PIS" ou "COFINS"
  cst = String(cst || "07").padStart(2, "0");
  if (["01", "02"].includes(cst)) {
    const v = r2(vProd * Number(aliq || 0) / 100);
    return { xml: `<${G}><${G}Aliq><CST>${cst}</CST><vBC>${n2(vProd)}</vBC><p${G}>${n4(aliq || 0)}</p${G}><v${G}>${n2(v)}</v${G}></${G}Aliq></${G}>`, v };
  }
  if (["04", "05", "06", "07", "08", "09"].includes(cst)) return { xml: `<${G}><${G}NT><CST>${cst}</CST></${G}NT></${G}>`, v: 0 };
  return { xml: `<${G}><${G}Outr><CST>${cst}</CST><vBC>0.00</vBC><p${G}>0.0000</p${G}><v${G}>0.00</v${G}></${G}Outr></${G}>`, v: 0 };
}

/**
 * emp: dados da empresa (config). d: dados da nota vindos do formulário.
 * Retorna { xml, chave, total } — XML ainda sem assinatura.
 */
/**
 * Regime de apuração do IBS/CBS da ME/EPP do Simples na data (AAAA-MM ou AAAA-MM-DD), como no campo regApIBSCBSSN da DPS:
 * 1 = IBS e CBS no Simples ("Simples puro", só destacados); 2 = CBS no Simples e IBS no regime regular; 3 = os dois no regime regular.
 * A opção é semestral (LC 123/2006, art. 13, §§ 9º e 10) e, pela lei, vale a partir de 2027; aqui vale desde regIbsCbsDesde
 * (vazio = sempre), para a Karla poder testar com notas de 2026. Fora do Simples ME/EPP devolve null.
 */
export function regimeIbsCbs(emp, data) {
  const crt = Number(emp.crt || 1);
  if (crt !== 1 && crt !== 2) return null;
  const mes = String(data || "").slice(0, 7), desde = String(emp.regIbsCbsDesde || "").slice(0, 7);
  const r = Number(emp.regIbsCbs || 1);
  return mes >= desde && [2, 3].includes(r) ? r : 1;
}

export function montarNFe(emp, d, { tpAmb, serie, numero, agora = new Date() }) {
  validar(emp, d);
  const t = agoraBelem(agora);
  const cUF = codigoUF(emp.uf || "PA");
  const cnpj = docId(emp.cnpj);
  const crt = Number(emp.crt || 1);
  const cNF = String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  const ser = String(serie).padStart(3, "0");
  const nNF = String(numero).padStart(9, "0");
  const chave43 = `${cUF}${t.aamm}${cnpj}55${ser}${nNF}1${cNF}`;
  const cDV = dvChave(chave43);
  const chave = chave43 + cDV;

  const ufDest = String(d.dest.uf).toUpperCase();
  const fora = ufDest !== String(emp.uf || "PA").toUpperCase();
  const doc = docId(d.dest.doc);
  const ieDest = dig(d.dest.ie);
  const indIEDest = ieDest ? 1 : 9;
  const indFinal = d.consumidorFinal ?? (ieDest ? 0 : 1);
  const indPres = Number(d.presenca || 1);

  let vProdTot = 0, vBCTot = 0, vICMSTot = 0, vPISTot = 0, vCOFINSTot = 0;
  const det = d.itens.map((it, i) => {
    const q = Number(it.qtd), vu = Number(it.vu);
    const vProd = r2(q * vu);
    let cfop = dig(it.cfop || emp.cfop || "5102");
    if (fora && cfop[0] === "5") cfop = "6" + cfop.slice(1);
    if (!fora && cfop[0] === "6") cfop = "5" + cfop.slice(1);
    const un = txt(it.unidade || "UN", 6);
    const icms = icmsXml(emp, { ...it, vProd }, crt);
    const pis = pisCofinsXml("PIS", it.cstPis || emp.cstPis, emp.aliqPis, vProd);
    const cof = pisCofinsXml("COFINS", it.cstCofins || emp.cstCofins, emp.aliqCofins, vProd);
    vProdTot += vProd; vBCTot += icms.vBC; vICMSTot += icms.vICMS; vPISTot += pis.v; vCOFINSTot += cof.v;
    const xProd = txt(it.descricao, 120);
    return `<det nItem="${i + 1}"><prod>` +
      `<cProd>${txt(it.codigo || String(i + 1), 60)}</cProd><cEAN>SEM GTIN</cEAN><xProd>${xProd}</xProd>` +
      `<NCM>${dig(it.ncm)}</NCM><CFOP>${cfop}</CFOP><uCom>${un}</uCom><qCom>${n4(q)}</qCom>` +
      `<vUnCom>${Number(vu).toFixed(10)}</vUnCom><vProd>${n2(vProd)}</vProd><cEANTrib>SEM GTIN</cEANTrib>` +
      `<uTrib>${un}</uTrib><qTrib>${n4(q)}</qTrib><vUnTrib>${Number(vu).toFixed(10)}</vUnTrib><indTot>1</indTot>` +
      `</prod><imposto>${icms.xml}${pis.xml}${cof.xml}</imposto></det>`;
  });
  vProdTot = r2(vProdTot);
  const vNF = r2(vProdTot);

  const tPag = String(d.pagamento || "17").padStart(2, "0");
  const vPag = tPag === "90" ? 0 : vNF;
  const card = ["03", "04"].includes(tPag) ? "<card><tpIntegra>2</tpIntegra></card>" : "";
  const xPag = tPag === "99" ? tag("xPag", txt(d.descricaoPagamento || "Outros", 60)) : "";

  const enderEmit = `<enderEmit>${tag("xLgr", txt(emp.logradouro))}${tag("nro", txt(emp.numero, 60))}${tag("xCpl", txt(emp.complemento))}` +
    `${tag("xBairro", txt(emp.bairro))}<cMun>${dig(emp.cMun || "1501402")}</cMun><xMun>${txt(emp.municipio || "Belem")}</xMun>` +
    `<UF>${esc((emp.uf || "PA").toUpperCase())}</UF><CEP>${dig(emp.cep)}</CEP><cPais>1058</cPais><xPais>BRASIL</xPais>${tag("fone", dig(emp.fone))}</enderEmit>`;

  const nomeDest = tpAmb === 2 ? NOME_HOMOLOGACAO : txt(d.dest.nome, 60);
  const enderDest = `<enderDest>${tag("xLgr", txt(d.dest.logradouro))}${tag("nro", txt(d.dest.numero, 60))}${tag("xCpl", txt(d.dest.complemento))}` +
    `${tag("xBairro", txt(d.dest.bairro))}<cMun>${dig(d.dest.cMun)}</cMun><xMun>${txt(d.dest.municipio)}</xMun><UF>${esc(ufDest)}</UF>` +
    `${tag("CEP", dig(d.dest.cep))}<cPais>1058</cPais><xPais>BRASIL</xPais>${tag("fone", dig(d.dest.fone))}</enderDest>`;

  const infAdic = d.observacoes ? `<infAdic><infCpl>${txt(d.observacoes, 2000)}</infCpl></infAdic>` : "";
  const indIntermed = [2, 3, 4, 9].includes(indPres) ? "<indIntermed>0</indIntermed>" : "";

  const xml =
    `<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe versao="4.00" Id="NFe${chave}">` +
    `<ide><cUF>${cUF}</cUF><cNF>${cNF}</cNF><natOp>${txt(emp.natOp || "Venda de mercadoria")}</natOp><mod>55</mod>` +
    `<serie>${Number(serie)}</serie><nNF>${Number(numero)}</nNF><dhEmi>${t.iso}</dhEmi><tpNF>1</tpNF>` +
    `<idDest>${fora ? 2 : 1}</idDest><cMunFG>${dig(emp.cMun || "1501402")}</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis>` +
    `<cDV>${cDV}</cDV><tpAmb>${tpAmb}</tpAmb><finNFe>1</finNFe><indFinal>${indFinal}</indFinal><indPres>${indPres}</indPres>` +
    `${indIntermed}<procEmi>0</procEmi><verProc>EmiteJa 1.0</verProc></ide>` +
    `<emit><CNPJ>${cnpj}</CNPJ><xNome>${txt(emp.razao)}</xNome>${tag("xFant", txt(emp.fantasia))}${enderEmit}` +
    `<IE>${dig(emp.ie)}</IE><CRT>${crt}</CRT>${regimeIbsCbs(emp, t.iso) === 3 ? "<tpRegimeIBSCBS>1</tpRegimeIBSCBS>" : ""}</emit>` +
    `<dest>${doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`}<xNome>${nomeDest}</xNome>${enderDest}` +
    `<indIEDest>${indIEDest}</indIEDest>${ieDest ? `<IE>${ieDest}</IE>` : ""}${tag("email", txt(d.dest.email, 60))}</dest>` +
    det.join("") +
    `<total><ICMSTot><vBC>${n2(vBCTot)}</vBC><vICMS>${n2(vICMSTot)}</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP>` +
    `<vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>${n2(vProdTot)}</vProd>` +
    `<vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol>` +
    `<vPIS>${n2(vPISTot)}</vPIS><vCOFINS>${n2(vCOFINSTot)}</vCOFINS><vOutro>0.00</vOutro><vNF>${n2(vNF)}</vNF></ICMSTot></total>` +
    `<transp><modFrete>${Number(d.frete ?? 9)}</modFrete></transp>` +
    `<pag><detPag><tPag>${tPag}</tPag>${xPag}<vPag>${n2(vPag)}</vPag>${card}</detPag></pag>` +
    infAdic +
    `</infNFe></NFe>`;

  return { xml, chave, total: vNF, dhEmi: t.iso };
}
