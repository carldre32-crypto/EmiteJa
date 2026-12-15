// Perfis por login do Windows. Na primeira execução, cadastra o usuário atual como administrador.
// Com a lista preenchida, quem não está nela só consulta. Atenção: quem tem acesso à pasta do servidor
// consegue abrir os arquivos direto; a proteção de verdade vem das permissões da pasta no Windows.
import fs from "node:fs";
import path from "node:path";
import { quem } from "./store.js";

export const PERFIS = { administrador: 3, emissor: 2, consulta: 1 };
let ARQ = null, MARCADOR = null;
const erroUsuarios = (msg) => Object.assign(new Error(`Acesso bloqueado: ${msg} Restaure usuarios.json de um backup íntegro antes de continuar.`), { usuario: true, arquivoDados: ARQ });
export function iniciar(dados) {
  ARQ = path.join(dados, "usuarios.json"); MARCADOR = path.join(dados, "usuarios.inicializado");
  if (!fs.existsSync(ARQ)) {
    if (fs.existsSync(MARCADOR)) throw erroUsuarios("usuarios.json desapareceu após a inicialização.");
    const primeiro = [{ login: quem().usuario, nome: "", perfil: "administrador", ativo: true }];
    try { const fd = fs.openSync(ARQ, "wx"); try { fs.writeSync(fd, JSON.stringify(primeiro, null, 2)); } finally { fs.closeSync(fd); } }
    catch (e) { if (e.code !== "EEXIST") throw e; }
  }
  try { fs.writeFileSync(MARCADOR, "EmiteJá — cadastro de usuários inicializado.\n", { flag: "wx" }); } catch (e) { if (e.code !== "EEXIST") throw e; }
  lista();
}
export const lista = () => {
  let l; try { l = JSON.parse(fs.readFileSync(ARQ, "utf8")); } catch (e) { throw erroUsuarios(e.code === "ENOENT" ? "usuarios.json não existe." : "usuarios.json está ilegível ou tem JSON inválido."); }
  if (!Array.isArray(l) || l.some((u) => !u || typeof u !== "object" || Array.isArray(u) || !String(u.login || "").trim() || !PERFIS[u.perfil] || (u.ativo != null && typeof u.ativo !== "boolean"))) throw erroUsuarios("usuarios.json não contém uma lista válida.");
  const logins = l.map((u) => norm(u.login)); if (new Set(logins).size !== logins.length) throw erroUsuarios("usuarios.json contém logins duplicados.");
  return l;
};
const norm = (s) => String(s || "").trim().toLowerCase();

export function atual() {
  const l = lista(), eu = norm(quem().usuario);
  if (!l.length) throw erroUsuarios("não há administrador cadastrado.");
  if (!l.some((x) => x.perfil === "administrador" && x.ativo !== false)) throw erroUsuarios("não há administrador ativo cadastrado.");
  const u = l.find((x) => norm(x.login) === eu && x.ativo !== false);
  return { login: quem().usuario, nome: u?.nome, perfil: u ? u.perfil : "consulta", naoCadastrado: !u };
}
export function exigir(perfil) {
  const u = atual();
  if (PERFIS[u.perfil] < PERFIS[perfil]) {
    throw Object.assign(new Error(`O usuário ${u.login} tem perfil "${u.perfil}" e não pode fazer isso${perfil === "administrador" ? " (só administrador)" : " (precisa ser emissor)"}.`), { usuario: true });
  }
  return u;
}
export function salvar(novaLista) {
  const l = (Array.isArray(novaLista) ? novaLista : []).map((u) => ({ login: String(u.login || "").trim(), nome: String(u.nome || "").trim(), perfil: PERFIS[u.perfil] ? u.perfil : "consulta", ativo: u.ativo !== false }))
    .filter((u) => u.login);
  if (l.length && !l.some((u) => norm(u.login) === norm(quem().usuario) && u.perfil === "administrador" && u.ativo))
    throw Object.assign(new Error(`Inclua você mesmo (${quem().usuario}) como administrador, para não perder o acesso.`), { usuario: true });
  if (!l.length) throw Object.assign(new Error("A lista de usuários não pode ficar vazia; mantenha ao menos um administrador ativo."), { usuario: true });
  const tmp = ARQ + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(l, null, 2)); fs.renameSync(tmp, ARQ);
  return l;
}
