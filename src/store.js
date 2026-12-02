// Arquivos locais na pasta "dados". Cada empresa tem a própria pasta em dados/empresas/<id>,
// com configuração, numeração, notas (XML) e certificado separados.
import fs from "node:fs";
import path from "node:path";

const ler = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
// Grava num arquivo temporário e troca, para não corromper se o PC desligar no meio.
const gravar = (f, obj) => { const tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, f); };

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
    salvarConfig(c) { gravar(CONFIG, c); },
    notas() { return ler(INDICE, []); },
    nota(chave) { return this.notas().find((n) => n.chave === chave); },
    salvarNota(reg) {
      const l = this.notas(); const i = l.findIndex((n) => n.chave === reg.chave);
      if (i >= 0) l[i] = { ...l[i], ...reg }; else l.unshift(reg);
      gravar(INDICE, l);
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
  const ATIVA = path.join(DADOS, "ativa.json");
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

  let ativaId = ler(ATIVA, {}).id;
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
  for (const k of ["config", "salvarConfig", "notas", "nota", "salvarNota", "salvarXml", "lerXml", "salvarPdf", "lerPdf"]) loja[k] = (...a) => atual[k](...a);
  Object.defineProperty(loja, "pfxPath", { get: () => atual.pfxPath });
  return loja;
}
