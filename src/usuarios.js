// Perfis por login do Windows. Sem ninguém cadastrado, todos podem tudo (como antes).
// Com a lista preenchida, quem não está nela só consulta. Atenção: quem tem acesso à pasta do servidor
// consegue abrir os arquivos direto; a proteção de verdade vem das permissões da pasta no Windows.
import fs from "node:fs";
import path from "node:path";
import { quem } from "./store.js";

export const PERFIS = { administrador: 3, emissor: 2, consulta: 1 };
const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return []; } };
let ARQ = null;
export function iniciar(dados) { ARQ = path.join(dados, "usuarios.json"); }
export const lista = () => ler(ARQ);
const norm = (s) => String(s || "").trim().toLowerCase();

export function atual() {
  const l = lista(), eu = norm(quem().usuario);
  if (!l.length) return { login: quem().usuario, perfil: "administrador", semCadastro: true };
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
  const tmp = ARQ + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(l, null, 2)); fs.renameSync(tmp, ARQ);
  return l;
}
