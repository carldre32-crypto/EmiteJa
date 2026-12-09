// Processo auxiliar dos testes de concorrência: tenta reservar a confirmação e imprime "ok" ou o erro.
// Argumentos: pasta base, id do pedido, impressão digital e, opcionalmente, o "agora" (ISO) para simular tempo passado.
import { criarStore } from "../src/store.js";
import { reservarConfirmacao } from "../src/envio.js";
const [base, id, hash, agora] = process.argv.slice(2);
try {
  criarStore(base).mudarConfirmacao(id, (n, p) => reservarConfirmacao(p, { id, hash, por: String(process.pid), ...(agora ? { agora: new Date(agora) } : {}) }));
  console.log("ok");
} catch (e) { console.log(e.message); }
