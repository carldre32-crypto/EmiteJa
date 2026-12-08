// Registro de operações e de erros de comunicação, em dados/registros/<tipo>-AAAA-MM.jsonl (uma linha por evento).
// Nunca grava senha, certificado ou o conteúdo das notas: só o que aconteceu, quem fez e o resultado.
import fs from "node:fs";
import path from "node:path";
import { quem } from "./store.js";

let PASTA = null;
export function iniciar(dados) { PASTA = path.join(dados, "registros"); fs.mkdirSync(PASTA, { recursive: true }); }

function anotar(tipo, ev) {
  if (!PASTA) return;
  const agora = new Date();
  const linha = JSON.stringify({ quando: agora.toISOString(), ...quem(), ...ev }) + "\n";
  try { fs.appendFileSync(path.join(PASTA, `${tipo}-${agora.toISOString().slice(0, 7)}.jsonl`), linha); }
  catch (e) { console.error("Não consegui gravar o registro:", e.message); } // o registro nunca impede a emissão
}

/** acao: emitir, consultar, cancelar, certificado, empresa…; resultado: autorizada, rejeitada, erro… */
export const operacao = (acao, dados = {}) => anotar("operacoes", { acao, ...dados });
/** servico: Emissor Nacional, SEFAZ…; falha de rede, tempo esgotado ou resposta inesperada. */
export const erroComunicacao = (servico, dados = {}) => anotar("erros", { servico, ...dados });

export function ler(tipo, mes) {
  if (!PASTA || !/^(operacoes|erros)$/.test(tipo) || !/^\d{4}-\d{2}$/.test(mes)) return [];
  const f = path.join(PASTA, `${tipo}-${mes}.jsonl`);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).reverse();
}
