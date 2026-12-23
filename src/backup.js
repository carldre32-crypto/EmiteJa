// Backup da pasta "dados": espelho incremental numa pasta escolhida (outro disco, pendrive, pasta sincronizada com a nuvem).
// Copia só o que é novo ou mudou; nunca apaga nada no destino. Depois confere os XMLs copiados pelo SHA-256 dos manifestos.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const IGNORA = /(^|[\\/])(\.trava[^\\/]*|[^\\/]*\.tmp|senha-[^\\/]*\.dpapi)$/;
const INTEGRIDADE = "integridade-backup.json";
const jsonCritico = (rel) => /(^|[\\/])(config|notas|tomadores|usuarios)\.json$/i.test(rel);
const sha256 = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const ler = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

export function config(dados) { return ler(path.join(dados, "backup.json"), {}); }
export function salvarConfig(dados, c) { fs.writeFileSync(path.join(dados, "backup.json"), JSON.stringify(c, null, 2)); }

function* arquivos(dir, base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name), rel = path.relative(base, f);
    if (IGNORA.test(rel) || rel === "backup.json") continue;
    if (e.isDirectory()) yield* arquivos(f, base); else if (e.isFile()) yield rel;
  }
}

/** Faz o backup de dados em <destino>/EmiteJa-backup. Retorna o resumo. */
export async function fazer(dados, destino) {
  if (!destino) throw Object.assign(new Error("Escolha a pasta de destino do backup."), { usuario: true });
  const alvo = path.join(destino, "EmiteJa-backup");
  if (path.resolve(alvo).startsWith(path.resolve(dados))) throw Object.assign(new Error("O destino do backup não pode ficar dentro da pasta de dados."), { usuario: true });
  try { fs.mkdirSync(alvo, { recursive: true }); } catch (e) { throw Object.assign(new Error(`Não consegui usar a pasta ${destino}: ${e.message}`), { usuario: true }); }
  let copiados = 0, iguais = 0, n = 0, preservados = 0;
  const recusados = [];
  const marca = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const manifestos = new Map(); // pasta de origem -> manifesto (lido uma vez)
  const manifestoDe = (dir) => { if (!manifestos.has(dir)) manifestos.set(dir, ler(path.join(dir, "manifesto.json"), null)); return manifestos.get(dir); };
  for (const rel of arquivos(dados)) {
    const de = path.join(dados, rel), para = path.join(alvo, rel);
    const a = fs.statSync(de); let b = null; try { b = fs.statSync(para); } catch {}
    if (jsonCritico(rel)) {
      try {
        const j = JSON.parse(fs.readFileSync(de, "utf8")), nomeJson = path.basename(rel).toLowerCase();
        const lista = nomeJson === "notas.json" || nomeJson === "tomadores.json" || nomeJson === "usuarios.json";
        if (!j || typeof j !== "object" || (lista && !Array.isArray(j)) || (!lista && Array.isArray(j))) throw new Error("estrutura inválida");
        if (nomeJson === "usuarios.json" && (!j.some((u) => u && u.perfil === "administrador" && u.ativo !== false) || j.some((u) => !u || !u.login || !["administrador", "emissor", "consulta"].includes(u.perfil)))) throw new Error("lista de usuários sem administrador válido");
        if (nomeJson === "notas.json" && j.some((n) => !n || typeof n.chave !== "string")) throw new Error("índice de notas inválido");
      }
      catch { recusados.push(`${rel}: JSON inválido ou ilegível; a cópia anterior foi preservada`); continue; }
      if (b && sha256(de) === sha256(para)) { iguais++; continue; }
      if (b) { fs.renameSync(para, `${para}.anterior-${marca}`); preservados++; b = null; }
    }
    if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) { iguais++; continue; }
    // Documentos fiscais (listados no manifesto da nota) nunca mudam. Antes de copiar, confere o SHA-256 da origem:
    // se não bate com o manifesto, o arquivo da pasta de dados está danificado e NÃO vai para o backup (a cópia que
    // já está lá fica como está). Se bate e o backup tem outra versão, a do backup é guardada com outro nome.
    const nome = path.basename(rel), man = manifestoDe(path.dirname(de));
    if (nome === "manifesto.json") {
      const novo = ler(de, null), velho = b ? ler(para, null) : null;
      const perde = velho && (!novo || Object.entries(velho).some(([k, v]) => !novo[k] || novo[k].sha256 !== v.sha256));
      if (!novo || perde) { recusados.push(`${rel}: o manifesto da pasta de dados ${novo ? "perdeu ou mudou registros" : "está ilegível"}; o do backup foi mantido`); continue; }
    } else if (man && man[nome]) {
      const h = sha256(de);
      if (h !== man[nome].sha256) { recusados.push(`${rel}: na pasta de dados está diferente do manifesto (pode estar danificado); a cópia do backup foi mantida`); continue; }
      if (b) {
        if (sha256(para) === h) { iguais++; continue; }
        fs.renameSync(para, `${para}.anterior-${marca}`); preservados++;
      }
    }
    // Históricos (declarações de redução e exceções de NBS): se o do backup for diferente, ele é guardado com outro nome.
    if (b && ["declaracoes-beneficio.jsonl", "excecoes-nbs.jsonl"].includes(nome) && sha256(de) !== sha256(para)) { fs.renameSync(para, `${para}.anterior-${marca}`); preservados++; }
    fs.mkdirSync(path.dirname(para), { recursive: true });
    fs.copyFileSync(de, para); fs.utimesSync(para, a.atime, a.mtime); copiados++;
    if (++n % 200 === 0) await new Promise((ok) => setImmediate(ok)); // não trava a tela em backups grandes
  }
  // Registra os hashes dos arquivos operacionais JSON já copiados para permitir conferência futura do backup.
  const hashesDados = {};
  for (const rel of arquivos(alvo)) if (jsonCritico(rel)) hashesDados[rel] = sha256(path.join(alvo, rel));
  fs.writeFileSync(path.join(alvo, INTEGRIDADE), JSON.stringify({ criadoEm: new Date().toISOString(), arquivos: hashesDados }, null, 2));
  const conf = await conferir(alvo);
  const r = { quando: new Date().toISOString(), destino: alvo, copiados, iguais, preservados, recusados: recusados.slice(0, 50), totalRecusados: recusados.length, ...conf };
  salvarConfig(dados, { ...config(dados), destino, ultimo: r });
  return r;
}

/** Teste de restauração: cada arquivo listado nos manifestos do backup precisa existir e ter o mesmo SHA-256. */
export async function conferir(alvo) {
  let conferidos = 0; const problemas = [];
  const arquivoIntegridade = path.join(alvo, INTEGRIDADE);
  if (fs.existsSync(arquivoIntegridade)) {
    const registro = ler(arquivoIntegridade, null);
    if (!registro || !registro.arquivos || typeof registro.arquivos !== "object") problemas.push(`${INTEGRIDADE} está ilegível`);
    else for (const [rel, hash] of Object.entries(registro.arquivos)) {
      const p = path.resolve(alvo, rel);
      if (!p.startsWith(path.resolve(alvo) + path.sep)) { problemas.push(`${rel} tem caminho inválido no manifesto de backup`); continue; }
      if (!fs.existsSync(p)) problemas.push(`${rel} não está no backup`);
      else if (sha256(p) !== hash) problemas.push(`${rel} está diferente do registro de integridade do backup`);
      else conferidos++;
    }
  }
  const visita = async (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) await visita(f);
      else if (e.name === "manifesto.json") {
        for (const [arq, m] of Object.entries(ler(f, {}))) {
          const p = path.join(dir, arq);
          if (!fs.existsSync(p)) problemas.push(`${path.relative(alvo, p)} não está no backup`);
          else if (sha256(p) !== m.sha256) problemas.push(`${path.relative(alvo, p)} está diferente do original`);
          else conferidos++;
        }
        await new Promise((ok) => setImmediate(ok));
      }
    }
  };
  if (fs.existsSync(alvo)) await visita(alvo);
  return { conferidos, problemas: problemas.slice(0, 50), totalProblemas: problemas.length };
}
