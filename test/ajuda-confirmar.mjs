// Processo auxiliar do teste de concorrência: tenta reservar a confirmação e imprime "ok" ou o erro.
import { criarStore } from "../src/store.js";
import { reservarConfirmacao } from "../src/envio.js";
const [base, id, hash] = process.argv.slice(2);
try {
  criarStore(base).mudarConfirmacao(id, (n, p) => reservarConfirmacao(p, { id, hash, por: String(process.pid) }));
  console.log("ok");
} catch (e) { console.log(e.message); }
