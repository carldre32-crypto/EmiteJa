// Processo auxiliar do teste de concorrência: tenta usar a confirmação e imprime "ok" ou o erro.
import { criarStore } from "../src/store.js";
import { validarConfirmacao } from "../src/envio.js";
const [base, id, hash] = process.argv.slice(2);
try {
  criarStore(base).decidirConfirmacao(id, "usar", (n, p) => validarConfirmacao(p, { id, hash }));
  console.log("ok");
} catch (e) { console.log(e.message); }
