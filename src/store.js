// Arquivos locais: configuração, numeração e notas (XML) na pasta "dados".
import fs from "node:fs";
import path from "node:path";

export function criarStore(base) {
  const DADOS = path.join(base, "dados");
  const NOTAS = path.join(DADOS, "notas");
  fs.mkdirSync(NOTAS, { recursive: true });
  const CONFIG = path.join(DADOS, "config.json");
  const INDICE = path.join(DADOS, "notas.json");

  const ler = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
  // Grava num arquivo temporário e troca, para não corromper se o PC desligar no meio.
  const gravar = (f, obj) => { const tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, f); };

  const padrao = { empresa: { uf: "PA", municipio: "Belem", cMun: "1501402", crt: 1, csosn: "102", cstIcms: "00", cstPis: "07", cstCofins: "07", cfop: "5102", natOp: "Venda de mercadoria" },
    nfe: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } },
    nfse: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } } };

  return {
    DADOS,
    pfxPath: path.join(DADOS, "certificado.pfx"),
    caExtraPath: path.join(DADOS, "ca-extra.pem"),
    config() { const c = ler(CONFIG, padrao); c.empresa = { ...padrao.empresa, ...c.empresa }; c.nfe = { ...padrao.nfe, ...c.nfe }; c.nfse = { ...padrao.nfse, ...c.nfse }; return c; },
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
    lerXml(reg, sufixo) {
      const f = path.join(NOTAS, reg.dhEmi.slice(0, 7), `${reg.chave}-${sufixo}.xml`);
      return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    },
  };
}
