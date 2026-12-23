// O que falta no cadastro da empresa para cada tipo de nota. Nenhum campo fiscal é preenchido pelo programa: o que falta vira
// aviso na tela e só para a nota que usa o campo (falta da NF-e não para a NFS-e, e falta da NFS-e não para a NF-e).
import { regimeDaEmpresa } from "./regime.js";

const dig = (s) => String(s ?? "").replace(/\D/g, "");
/** Percentual digitado ("0,65", "19", 0) em número; vazio ou inválido vira NaN, nunca zero. */
export const pct = (v) => (/^\d+([.,]\d+)?$/.test(String(v ?? "").trim()) ? Number(String(v).trim().replace(",", ".")) : NaN);
const montador = (emp) => {
  const l = [], antigo = (k) => (emp.aConfirmar || []).includes(k);
  // antigo: valor gravado por versão antiga, ainda sem confirmação (src/store.js); conta como não informado.
  return { l, campo: (campo, ok, nome) => { if (antigo(campo)) l.push({ campo, nome: `${nome} (confirme o valor antigo "${emp[campo]}")` }); else if (!ok) l.push({ campo, nome }); } };
};

/** Faltas do cadastro para a NFS-e na data da nota: [{ campo, nome }]. O regime em si é pendência de regimeDaEmpresa. */
export function faltasNfse(emp, data) {
  const { l, campo } = montador(emp), r = regimeDaEmpresa(emp, data);
  campo("cMun", dig(emp.cMun).length === 7, "município da empresa (código IBGE)");
  if (r.opSimpNac === 3) campo("pTotTribSN", pct(emp.pTotTribSN) >= 0, "% total de tributos do Simples (se for zero, digite 0)");
  if (r.opSimpNac === 1 || (r.opSimpNac === 3 && r.regApTribSN !== 1)) campo("regEspTrib", ["0", "1", "2", "3", "4", "5", "6", "9"].includes(String(emp.regEspTrib ?? "")), "regime especial do ISS");
  if (r.opSimpNac === 1) for (const [k, n] of [["pTotTribFed", "federais"], ["pTotTribEst", "estaduais"], ["pTotTribMun", "municipais"]]) campo(k, pct(emp[k]) >= 0, `% aproximado de tributos ${n} (Lei 12.741; se for zero, digite 0)`);
  return l;
}

/** Faltas do cadastro para a NF-e: [{ campo, nome }]. O CRT é pendência de regimeDaEmpresa. */
export function faltasNfe(emp) {
  const { l, campo } = montador(emp), { opSimpNac } = regimeDaEmpresa(emp, "");
  campo("ie", dig(emp.ie), "inscrição estadual da empresa");
  campo("razao", emp.razao, "razão social da empresa");
  for (const k of ["logradouro", "numero", "bairro", "cep"]) campo(k, emp[k], `${k} da empresa`);
  campo("cMun", dig(emp.cMun).length === 7 && emp.municipio && emp.uf, "município da empresa (código IBGE)");
  if (emp.uf && emp.uf !== "PA") campo("cMun", false, "município no Pará (a NF-e do EmiteJá só atende empresas do PA)");
  campo("natOp", String(emp.natOp || "").trim(), "natureza da operação");
  campo("cfop", dig(emp.cfop).length === 4, "CFOP");
  if (opSimpNac === 1) {
    campo("cstIcms", emp.cstIcms, "CST do ICMS");
    if (String(emp.cstIcms) === "00") campo("aliqIcms", pct(emp.aliqIcms) >= 0, "alíquota do ICMS");
  } else if (opSimpNac) campo("csosn", emp.csosn, "CSOSN");
  for (const [k, n] of [["Pis", "PIS"], ["Cofins", "COFINS"]]) {
    campo("cst" + k, dig(emp["cst" + k]).length === 2, `CST do ${n} (2 dígitos)`);
    if (["01", "02"].includes(String(emp["cst" + k]))) campo("aliq" + k, pct(emp["aliq" + k]) >= 0, `alíquota do ${n}`);
  }
  return l;
}
export const textoFaltas = (l) => l.map((f) => f.nome).join(", ");
