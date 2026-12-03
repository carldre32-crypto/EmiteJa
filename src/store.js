// Arquivos locais na pasta "dados". Cada empresa tem a própria pasta em dados/empresas/<id>,
// com configuração, numeração, notas (XML) e certificado separados.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

const ler = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
// Grava num arquivo temporário e troca, para não corromper se o PC desligar no meio.
// No Windows a troca falha (EPERM/EBUSY) se outro computador estiver lendo o arquivo naquele instante: tenta de novo.
const gravar = (f, obj) => {
  const tmp = f + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  for (let t = 0; ; t++) {
    try { fs.renameSync(tmp, f); return; } catch (e) {
      if (t >= 20 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
};

// Quem está usando o programa (a pasta "dados" fica no servidor e várias pessoas abrem o EmiteJá ao mesmo tempo).
export const quem = () => { try { return { usuario: os.userInfo().username, computador: os.hostname() }; } catch { return { usuario: "?", computador: os.hostname() }; } };
const quemTxt = () => { const q = quem(); return `${q.usuario} em ${q.computador}`; };

// Trava entre computadores: um arquivo ".trava" criado de forma exclusiva na pasta da empresa.
// Só protege trechos curtos (ler e gravar os arquivos JSON); o envio ao governo acontece fora dela.
// Uma trava com mais de 30 s é de um programa que fechou no meio e pode ser descartada.
const dorme = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function comTravaArquivo(pasta, fn, { espera = 15000, velha = 30000 } = {}) {
  const f = path.join(pasta, ".trava");
  const ate = Date.now() + espera;
  let fd;
  for (;;) {
    try { fd = fs.openSync(f, "wx"); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(f).mtimeMs > velha) { fs.rmSync(f, { force: true }); continue; } } catch { continue; }
      if (Date.now() > ate) {
        let dono = ""; try { dono = JSON.parse(fs.readFileSync(f, "utf8")).quem; } catch {}
        throw Object.assign(new Error(`Os dados desta empresa estão sendo gravados por outro computador${dono ? " (" + dono + ")" : ""}. Tente de novo em alguns segundos.`), { usuario: true });
      }
      dorme(40 + Math.random() * 60);
    }
  }
  try { fs.writeSync(fd, JSON.stringify({ quem: quemTxt(), desde: new Date().toISOString() })); } catch {}
  try { return fn(); } finally { try { fs.closeSync(fd); } catch {} fs.rmSync(f, { force: true }); }
}

// Nota sendo enviada agora (por este ou por outro computador). Passados 3 minutos sem resposta, vira "situação incerta".
export const ENVIO_MAX_MS = 3 * 60 * 1000;
export const enviandoAgora = (n) => n.status === "pendente" && n.enviandoDesde && Date.now() - Date.parse(n.enviandoDesde) < ENVIO_MAX_MS;
// Números já usados (ou em uso) não podem ser repetidos. Rejeitada e não enviada liberam o número.
const OCUPA_NUMERO = ["pendente", "autorizada", "cancelada", "denegada", "substituida"];

const padrao = () => ({ empresa: { uf: "PA", municipio: "Belem", cMun: "1501402", crt: 1, csosn: "102", cstIcms: "00", cstPis: "07", cstCofins: "07", cfop: "5102", natOp: "Venda de mercadoria" },
  nfe: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } },
  nfse: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } } });

function lojaEmpresa(pasta) {
  const NOTAS = path.join(pasta, "notas");
  fs.mkdirSync(NOTAS, { recursive: true });
  const CONFIG = path.join(pasta, "config.json");
  const INDICE = path.join(pasta, "notas.json");
  return {
    pasta,
    pfxPath: path.join(pasta, "certificado.pfx"),
    config() { const p = padrao(); const c = ler(CONFIG, p); c.empresa = { ...p.empresa, ...c.empresa }; c.nfe = { ...p.nfe, ...c.nfe }; c.nfse = { ...p.nfse, ...c.nfse }; return c; },
    salvarConfig(c) { comTravaArquivo(pasta, () => gravar(CONFIG, c)); },
    // Lê, altera e grava a configuração sob a trava, sem apagar o que outro computador acabou de gravar.
    atualizarConfig(fn) { return comTravaArquivo(pasta, () => { const c = this.config(); const r = fn(c); gravar(CONFIG, c); return r; }); },
    notas() { return ler(INDICE, []); },
    nota(chave) { return this.notas().find((n) => n.chave === chave); },
    salvarNota(reg) {
      comTravaArquivo(pasta, () => {
        const l = this.notas(); const i = l.findIndex((n) => n.chave === reg.chave);
        if (i >= 0) l[i] = { ...l[i], ...reg }; else l.unshift(reg);
        gravar(INDICE, l);
      });
    },
    // Menor número livre para a série: nunca abaixo de um número já usado ou em uso.
    minimoLivre(tipo, tpAmb, serie, notas = this.notas()) {
      let m = 1;
      for (const n of notas) if ((n.tipo === "nfse") === (tipo === "nfse") && n.tpAmb === tpAmb && Number(n.serie) === Number(serie) && OCUPA_NUMERO.includes(n.status)) m = Math.max(m, Number(n.numero) + 1);
      return m;
    },
    /**
     * Reserva o próximo número e grava a nota como "pendente" (enviando), tudo sob a trava.
     * montar(numero, serie, cfg) devolve o registro da nota. Retorna { reg } ou { ocupada } se outra nota da
     * mesma empresa e ambiente está sendo enviada agora, ou lança erro se há nota com situação incerta.
     */
    reservar(tipo, tpAmb, montar) {
      return comTravaArquivo(pasta, () => {
        const cfg = this.config(); const notas = this.notas();
        const mesmo = (n) => (n.tipo === "nfse") === (tipo === "nfse") && n.tpAmb === tpAmb;
        const agora = notas.find((n) => mesmo(n) && enviandoAgora(n));
        if (agora) return { ocupada: agora };
        const pend = notas.find((n) => mesmo(n) && n.status === "pendente");
        if (pend) throw Object.assign(new Error(tipo === "nfse"
          ? `A NFS-e (DPS nº ${pend.numero}) ficou com situação incerta. Clique em "Consultar" nela, em Notas emitidas, antes de emitir outra.`
          : `A nota nº ${pend.numero} ficou com situação incerta. Clique em "Consultar" nela, em Notas emitidas, antes de emitir outra.`), { usuario: true });
        const grupo = tipo === "nfse" ? cfg.nfse : cfg.nfe;
        const serie = grupo.serie[tpAmb];
        const numero = Math.max(Number(grupo.proximo[tpAmb]) || 1, this.minimoLivre(tipo, tpAmb, serie, notas));
        const reg = { ...montar(numero, serie, cfg), status: "pendente", enviandoDesde: new Date().toISOString(), enviadoPor: quemTxt() };
        notas.unshift(reg);
        gravar(INDICE, notas);
        return { reg };
      });
    },
    // Depois de usado, o próximo número passa a ser o seguinte (nunca volta para trás).
    avancar(tipo, tpAmb, numero) {
      this.atualizarConfig((c) => { const g = tipo === "nfse" ? c.nfse : c.nfe; if (!(Number(g.proximo[tpAmb]) > numero)) g.proximo[tpAmb] = numero + 1; });
    },
    pastaMes(dhEmi) { const p = path.join(NOTAS, dhEmi.slice(0, 7)); fs.mkdirSync(p, { recursive: true }); return p; },
    salvarXml(reg, sufixo, xml) {
      const f = path.join(this.pastaMes(reg.dhEmi), `${reg.chave}-${sufixo}.xml`);
      fs.writeFileSync(f, xml); return f;
    },
    salvarPdf(reg, nome, buf) { const f = path.join(this.pastaMes(reg.dhEmi), `${reg.chave}-${nome}.pdf`); fs.writeFileSync(f, buf); return f; },
    lerPdf(reg, nome) { const f = path.join(NOTAS, reg.dhEmi.slice(0, 7), `${reg.chave}-${nome}.pdf`); return fs.existsSync(f) ? fs.readFileSync(f) : null; },
    lerXml(reg, sufixo) {
      const f = path.join(NOTAS, reg.dhEmi.slice(0, 7), `${reg.chave}-${sufixo}.xml`);
      return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    },
  };
}

export function criarStore(base) {
  const DADOS = path.join(base, "dados");
  const EMPRESAS = path.join(DADOS, "empresas");
  // Empresa selecionada lembrada por usuário do Windows (a pasta é compartilhada no servidor).
  const ATIVA_GERAL = path.join(DADOS, "ativa.json");
  const ATIVA = path.join(DADOS, "ativa-" + crypto.createHash("sha256").update(quemTxt().toLowerCase()).digest("hex").slice(0, 16) + ".json");
  fs.mkdirSync(EMPRESAS, { recursive: true });
  const idValido = (id) => /^[a-z0-9-]{1,40}$/.test(String(id));
  const lista = () => fs.readdirSync(EMPRESAS, { withFileTypes: true }).filter((d) => d.isDirectory() && idValido(d.name)).map((d) => d.name).sort();

  // Versão antiga guardava uma empresa só direto em "dados": move para dados/empresas/<CNPJ>.
  const antigo = path.join(DADOS, "config.json");
  if (fs.existsSync(antigo)) {
    const cnpj = String(ler(antigo, {}).empresa?.cnpj || "").toLowerCase().replace(/[^0-9a-z]/g, "");
    let id = cnpj.length === 14 ? cnpj : "empresa-1";
    if (lista().includes(id)) id = id + "-" + Date.now().toString(36);
    const destino = path.join(EMPRESAS, id);
    fs.mkdirSync(destino, { recursive: true });
    for (const f of ["config.json", "notas.json", "notas", "certificado.pfx"]) {
      const de = path.join(DADOS, f);
      if (fs.existsSync(de)) fs.renameSync(de, path.join(destino, f));
    }
    gravar(ATIVA, { id });
  }

  const nova = () => {
    let id; do { id = "nova-" + Date.now().toString(36); } while (lista().includes(id));
    fs.mkdirSync(path.join(EMPRESAS, id), { recursive: true });
    return id;
  };
  if (!lista().length) gravar(ATIVA, { id: nova() });

  let ativaId = ler(ATIVA, null)?.id || ler(ATIVA_GERAL, {}).id;
  if (!lista().includes(ativaId)) ativaId = lista()[0];
  let atual = lojaEmpresa(path.join(EMPRESAS, ativaId));

  const loja = {
    DADOS,
    caExtraPath: path.join(DADOS, "ca-extra.pem"),
    get ativa() { return ativaId; },
    get atual() { return atual; },
    empresas() {
      return lista().map((id) => {
        const l = lojaEmpresa(path.join(EMPRESAS, id));
        const e = l.config().empresa;
        return { id, nome: e.fantasia || e.razao || "Empresa sem nome", razao: e.razao || "", cnpj: e.cnpj || "", certificado: fs.existsSync(l.pfxPath) };
      });
    },
    usar(id) {
      if (!idValido(id) || !lista().includes(id)) throw new Error("Empresa não encontrada.");
      ativaId = id; atual = lojaEmpresa(path.join(EMPRESAS, id)); gravar(ATIVA, { id });
    },
    nova() { const id = nova(); this.usar(id); return id; },
    pastaDe(id) { if (!idValido(id) || !lista().includes(id)) throw new Error("Empresa não encontrada."); return path.join(EMPRESAS, id); },
    // Excluir tira a empresa da lista, mas guarda tudo em dados/excluidas: a lei pede os XMLs por 5 anos.
    excluir(id) {
      const de = this.pastaDe(id);
      const EXC = path.join(DADOS, "excluidas"); fs.mkdirSync(EXC, { recursive: true });
      const carimbo = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
      const para = path.join(EXC, `${id}-${carimbo}`);
      fs.renameSync(de, para);
      if (!lista().length) nova();
      if (id === ativaId) this.usar(lista()[0]);
      return para;
    },
    // Quando uma empresa nova ganha CNPJ, a pasta passa a ter o CNPJ como nome.
    renomearPeloCnpj() {
      // Pasta com o CNPJ em minúsculas (o CNPJ alfanumérico tem letras).
      const cnpj = String(atual.config().empresa.cnpj || "").toLowerCase().replace(/[^0-9a-z]/g, "");
      if (!ativaId.startsWith("nova-") || cnpj.length !== 14 || lista().includes(cnpj)) return null;
      const antes = ativaId;
      fs.renameSync(path.join(EMPRESAS, antes), path.join(EMPRESAS, cnpj));
      this.usar(cnpj);
      return { antes, depois: cnpj };
    },
    cnpjEmUso(cnpj, exceto) {
      const so = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
      cnpj = so(cnpj);
      return cnpj && this.empresas().find((e) => e.id !== exceto && so(e.cnpj) === cnpj);
    },
  };
  // Atalhos para a empresa selecionada.
  for (const k of ["config", "salvarConfig", "atualizarConfig", "notas", "nota", "salvarNota", "salvarXml", "lerXml", "salvarPdf", "lerPdf", "reservar", "avancar", "minimoLivre"]) loja[k] = (...a) => atual[k](...a);
  Object.defineProperty(loja, "pfxPath", { get: () => atual.pfxPath });
  return loja;
}
