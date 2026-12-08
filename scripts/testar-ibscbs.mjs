// Testes de regressão do IBS/CBS por vigência e do grupo PIS/COFINS da DPS. Rodar: npm run testar
import assert from "node:assert/strict";
import { aliquotasNaCompetencia, conferirNfse } from "../src/ibscbs.js";
import { montarDps, erroDePisCofins } from "../src/nfse.js";

const nota = ({ cbs, uf, mun }) => `<NFSe><infNFSe><IBSCBS><valores><uf><pIBSUF>${uf}</pIBSUF></uf><mun><pIBSMun>${mun}</pIBSMun></mun><fed><pCBS>${cbs}</pCBS></fed></valores></IBSCBS></infNFSe></NFSe>`;

// Vigência pela competência
assert.equal(aliquotasNaCompetencia("2026-12-01").cbs, 0.9);
assert.equal(aliquotasNaCompetencia("2026-12").ibsMun, 0);
assert.equal(aliquotasNaCompetencia("2027-01-01").ibsUf, 0.05);
assert.equal(aliquotasNaCompetencia("2027-01").ibsMun, 0.05);
assert.equal(aliquotasNaCompetencia("2028-12").cbs, 11.2);
assert.equal(aliquotasNaCompetencia("2029-01"), null);
assert.notEqual(aliquotasNaCompetencia("2026-12"), aliquotasNaCompetencia("2027-01")); // anos não compartilham

// Nota do Emitê (produção, competência 12/2026): bate com 2026
assert.equal(conferirNfse(nota({ cbs: "0.90", uf: "0.10", mun: "0.00" }), "2026-12-01", 1).ok, true);
// Nota de teste nº 8 (Produção Restrita, competência 12/2026): parâmetros de 2027 -> aviso
const t = conferirNfse(nota({ cbs: "11.20", uf: "0.05", mun: "0.05" }), "2026-12-01", 1);
assert.equal(t.ok, false);
assert.equal(t.divergencias.length, 3);
assert.match(t.aviso, /CBS 11,20% em vez de 0,90%/);
// A mesma nota de teste, se a competência fosse 2027 e o regime regular, estaria certa
assert.equal(conferirNfse(nota({ cbs: "11.20", uf: "0.05", mun: "0.05" }), "2027-03-01", 3).ok, true);
// 2027 no Simples puro: tributo no DAS, não confere
assert.equal(conferirNfse(nota({ cbs: "0.90", uf: "0.10", mun: "0" }), "2027-03-01", 1).ok, true);
// Sem grupo IBS/CBS ou competência fora das vigências: nada a conferir
assert.equal(conferirNfse("<NFSe/>", "2026-12-01"), null);
assert.equal(conferirNfse(nota({ cbs: 9, uf: 1, mun: 1 }), "2030-01-01"), null);

// DPS: ME/EPP do Simples manda "0 - PIS/COFINS/CSLL Não Retidos"; regime normal não; reenvio sem o grupo
const emp = { cnpj: "11222333000181", crt: 1, cTribNac: "171901", cTribMun: "001", fone: "9132412526", email: "a@b.com.br" };
const d = { descricao: "Assessoria contábil", valor: 1621, competencia: "2026-12-01" };
const base = { tpAmb: 2, serie: 900, nDPS: 1 };
const x1 = montarDps(emp, d, base).xml;
assert.match(x1, /<tribMun>.*<\/tribMun><tribFed><piscofins><CST>00<\/CST><tpRetPisCofins>0<\/tpRetPisCofins><\/piscofins><\/tribFed><totTrib>/);
assert.match(x1, /<cTribMun>001<\/cTribMun>/);
assert.match(x1, /<fone>9132412526<\/fone><email>a@b.com.br<\/email>/);
assert.doesNotMatch(montarDps(emp, d, { ...base, semPisCofins: true }).xml, /tribFed/);
assert.doesNotMatch(montarDps({ ...emp, crt: 3 }, d, base).xml, /tribFed/);
assert.equal(erroDePisCofins(["E1235 ... elemento 'tribFed' inválido"]), true);
assert.equal(erroDePisCofins(["E0314 código de tributação municipal"]), false);
console.log("ok: testes de IBS/CBS por vigência e PIS/COFINS passaram");
