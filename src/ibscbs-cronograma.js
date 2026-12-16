// Cronograma oficial de obrigatoriedade do IBS/CBS na NFS-e.
// Fonte: Ato Conjunto RFB/CGIBS nº 4/2026 (DOU 31/07/2026), art. 1º, III e § 1º, na redação do Ato Conjunto
// RFB/CGIBS nº 7/2026 (DOU 13/11/2026). Textos lidos em 16/12/2026 (PDFs publicados pelo CGIBS e pela Fenacon).
// - Caput: a obrigação vale "em relação aos fatos geradores que vierem a ocorrer a partir" de cada data. O EmiteJá
//   usa a competência da nota (dCompet) como data do fato gerador.
// - Inciso III (NFS-e), fora do Simples: a) plataformas digitais, b) subitens 1.03, 1.05 e 1.09, c) subitem 16.01:
//   01/03/2027; d) demais serviços da lista da LC 116: 01/10/2026; e) a h) bens imateriais, condomínio, locações e
//   demais fornecimentos fora da lista da LC 116: 01/01/2027.
// - § 1º (optantes pelo Simples Nacional, o que inclui o MEI): I) alíneas d a h: 01/01/2027; II) demais: 01/03/2027.
// - Os atos não falam de MEI em separado nem de "campo facultativo": antes da data, a NFS-e sem o grupo é aceita
//   (nota 10 de 16/12/2026 autorizada sem ele) e o EmiteJá pede confirmação.
export const CRONOGRAMA = {
  fonte: "Ato Conjunto RFB/CGIBS nº 4/2026, art. 1º, III e § 1º, com a redação do Ato Conjunto nº 7/2026",
  regras: [
    { alinea: "a", categorias: ["normal"], plataforma: true, desde: "2027-03-01", texto: "plataforma digital (alínea a do inciso III)" },
    { alinea: "a", categorias: ["simples", "mei"], plataforma: true, desde: "2027-03-01", texto: "Simples Nacional, plataforma digital (§ 1º, II)" },
    { alinea: "b", categorias: ["normal"], subitens: ["1.03", "1.05", "1.09"], desde: "2027-03-01", texto: "subitens 1.03, 1.05 e 1.09 da LC 116 (alínea b do inciso III)" },
    { alinea: "c", categorias: ["normal"], subitens: ["16.01"], desde: "2027-03-01", texto: "subitem 16.01 da LC 116 (alínea c do inciso III)" },
    { alinea: "b", categorias: ["simples", "mei"], subitens: ["1.03", "1.05", "1.09", "16.01"], desde: "2027-03-01", texto: "Simples Nacional, subitens 1.03, 1.05, 1.09 e 16.01 (§ 1º, II)" },
    { alinea: "d", categorias: ["normal"], listaLc116: true, desde: "2026-10-01", texto: "serviço da lista da LC 116 (alínea d do inciso III)" },
    { alinea: "e-h", categorias: ["normal"], desde: "2027-01-01", texto: "fornecimento fora da lista da LC 116 (alíneas e a h do inciso III)" },
    { alinea: "d-h", categorias: ["simples", "mei"], desde: "2027-01-01", texto: "Simples Nacional, alíneas d a h (§ 1º, I)" },
  ],
};
