// Arquivos locais na pasta "dados". Cada empresa tem a própria pasta em dados/empresas/<id>,
// com configuração, numeração, notas (XML) e certificado separados.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";

const erroArquivoJson = (f, motivo) => Object.assign(new Error(`Não foi possível ler ${path.basename(f)} (${motivo}). O arquivo original foi preservado. Restaure uma cópia íntegra antes de continuar.`), { usuario: true, arquivoDados: f });
const ler = (f, d) => {
  let texto;
  try { texto = fs.readFileSync(f, "utf8"); }
  catch (e) { if (e.code === "ENOENT") return d; throw erroArquivoJson(f, e.message); }
  try { return JSON.parse(texto); } catch { throw erroArquivoJson(f, "JSON inválido"); }
};
// Grava num arquivo temporário e troca, para não corromper se o PC desligar no meio.
// No Windows a troca falha (EPERM/EBUSY) se outro computador estiver lendo o arquivo naquele instante: tenta de novo.
const gravar = (f, obj) => gravarTexto(f, JSON.stringify(obj, null, 2));
const gravarTexto = (f, texto) => {
  const tmp = f + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, texto);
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
// Travas do mesmo PC são recolhidas quando o processo dono já fechou; de outro PC (ou de versão antiga), só depois de 10 min.
const dorme = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function comTravaArquivo(pasta, fn, { espera = 15000, velha = 30000 } = {}) {
  const f = path.join(pasta, ".trava");
  const ate = Date.now() + espera;
  let fd;
  for (;;) {
    try { fd = fs.openSync(f, "wx"); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (travaAbandonada(f, velha)) { fs.rmSync(f, { force: true }); continue; } } catch { continue; }
      if (Date.now() > ate) {
        let dono = ""; try { dono = JSON.parse(fs.readFileSync(f, "utf8")).quem; } catch {}
        throw Object.assign(new Error(`Os dados desta empresa estão sendo gravados por outro computador${dono ? " (" + dono + ")" : ""}. Tente de novo em alguns segundos. Se persistir, peça ao administrador para conferir a trava no computador indicado antes de removê-la.`), { usuario: true });
      }
      dorme(40 + Math.random() * 60);
    }
  }
  try { fs.writeSync(fd, JSON.stringify({ quem: quemTxt(), host: os.hostname(), pid: process.pid, desde: new Date().toISOString() })); } catch {}
  try { return fn(); } finally { try { fs.closeSync(fd); } catch {} fs.rmSync(f, { force: true }); }
}

// Nota sendo enviada agora (por este ou por outro computador). Passados 3 minutos sem resposta, vira "situação incerta".
export const ENVIO_MAX_MS = 3 * 60 * 1000;
export const enviandoAgora = (n) => n.status === "pendente" && n.enviandoDesde && Date.now() - Date.parse(n.enviandoDesde) < ENVIO_MAX_MS;
// Números já usados (ou em uso) não podem ser repetidos. Rejeitada e não enviada liberam o número.
const OCUPA_NUMERO = ["pendente", "autorizada", "cancelada", "denegada", "substituida", "numero_usado"];

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
// A trava só cobre ler+gravar JSON (segundos). 10 min cobre relógios bem desacertados entre PCs da rede.
const TRAVA_REMOTA_VELHA = 10 * 60 * 1000;
function travaAbandonada(f, velha) {
  const idade = Date.now() - fs.statSync(f).mtimeMs;
  if (idade <= velha) return false;
  let dono; try { dono = JSON.parse(fs.readFileSync(f, "utf8")); } catch { dono = null; }
  if (dono?.host && dono?.pid) {
    // Outro PC: o relógio dele pode estar diferente do nosso, então só uma trava muito velha é descartada.
    if (dono.host !== os.hostname()) return idade > TRAVA_REMOTA_VELHA;
    try { process.kill(Number(dono.pid), 0); return false; } catch (e) { return e.code === "ESRCH"; }
  }
  // Trava de versão antiga (sem hostname/PID): mesma regra da trava de outro PC.
  return idade > TRAVA_REMOTA_VELHA;
}
// Competência da nota (AAAA-MM): a informada na emissão ou, sem ela, o mês de emissão.
export const competenciaDe = (reg) => (/^\d{4}-\d{2}/.test(String(reg.competencia || "")) ? String(reg.competencia).slice(0, 7) : String(reg.dhEmi || new Date().toISOString()).slice(0, 7));

const padrao = () => ({ empresa: {},
  nfe: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } },
  nfse: { serie: { 1: 1, 2: 1 }, proximo: { 1: 1, 2: 1 } } });

// Campos fiscais que versões antigas preenchiam sozinhas (CRT 1, Simples puro, Belém, CSOSN 102...). O valor gravado não é
// apagado, mas sem a confirmação de alguém (empresa.confirmados[campo] = { por, em }) conta como não informado na emissão.
export const CAMPOS_CONFIRMAR = ["crt", "regIbsCbs", "cMun", "csosn", "cstIcms", "cstPis", "cstCofins", "cfop", "natOp"];
const vazio = (v) => v == null || String(v).trim() === "";
const aConfirmar = (e) => CAMPOS_CONFIRMAR.filter((k) => !vazio(e[k]) && !e.confirmados?.[k]);
/**
 * Confere o que a tela mandou nos CAMPOS_CONFIRMAR: valor escolhido fica confirmado; vazio num campo ainda não confirmado mantém
 * o valor antigo guardado (nada se perde); vazio num já confirmado apaga. Devolve os campos para juntar à empresa.
 */
export function confirmarCampos(atual, enviada, por, em = new Date().toISOString()) {
  const r = {}, confirmados = { ...atual.confirmados };
  for (const k of CAMPOS_CONFIRMAR) {
    if (!(k in enviada)) continue;
    if (!vazio(enviada[k])) { if (!confirmados[k] || String(atual[k]) !== String(enviada[k])) confirmados[k] = { por, em }; }
    else if (confirmados[k]) delete confirmados[k];
    else if (!vazio(atual[k])) r[k] = atual[k];
  }
  return { ...r, confirmados };
}

// Históricos em que só se acrescenta, um arquivo por empresa: declarações de redução e exceções de NBS. Cada linha leva o hash da
// anterior e a Configuração guarda o último hash (marca): mudar, tirar, reordenar OU acrescentar linha por fora é percebido, e nada
// do histórico vale mais. Gravação em 3 passos: a Configuração anuncia a linha (marca.pendente), a linha entra no arquivo, a marca
// anda. Se o programa cair no meio, a linha anunciada é aceita (se entrou) ou ignorada (se não entrou), sem confundir com adulteração.
// shortcut: é prova de alteração, não proibição: quem tem a pasta "dados" pode refazer o arquivo inteiro e a Configuração
// juntos; para impedir isso, guardar os hashes fora do computador (ou assinar cada linha com o certificado do contador).
const HISTORICOS = {
  beneficio: { arquivo: "declaracoes-beneficio", chave: "cClassTrib", marca: "beneficiosMarca", lista: "beneficios", erro: "beneficiosErro", nome: "das declarações de redução", vazio: "Não há declaração para retirar." },
  excecaoNbs: { arquivo: "excecoes-nbs", chave: "par", marca: "excecoesNbsMarca", lista: "excecoesNbs", erro: "excecoesNbsErro", nome: "das exceções de NBS", vazio: "Não há exceção para revogar." },
};
/** Campos da empresa que nascem dos históricos: nunca vêm da tela. */
export const CAMPOS_HISTORICO = Object.values(HISTORICOS).flatMap((h) => [h.marca, h.lista, h.erro]);
const hashLinha = ({ hash, ...l }) => sha256(JSON.stringify(l));
function lerHistorico(pasta, h, marca) {
  let texto; try { texto = fs.readFileSync(path.join(pasta, h.arquivo + ".jsonl"), "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; texto = ""; }
  try {
    const linhas = texto.split("\n").filter(Boolean).map((t) => JSON.parse(t));
    linhas.forEach((l, i) => { if (l.n !== i + 1 || l.anterior !== (i ? linhas[i - 1].hash : "") || l.hash !== hashLinha(l)) throw 0; });
    const ate = (l, m) => (l?.n || 0) === (m?.n || 0) && (l?.hash || "") === (m?.hash || "");
    if (!ate(linhas.at(-1), marca) && !(marca?.pendente && ate(linhas.at(-1), marca.pendente) && ate(linhas.at(-2), marca))) throw 0;
    return { texto, linhas };
  } catch { return { texto, linhas: [], erro: `O histórico ${h.nome} desta empresa foi alterado fora do EmiteJá ou está incompleto, e nada dele é aceito. O contador precisa declarar de novo em Configuração; o arquivo atual fica guardado.` }; }
}

function lojaEmpresa(pasta) {
  const NOTAS = path.join(pasta, "notas");
  fs.mkdirSync(NOTAS, { recursive: true });
  const CONFIG = path.join(pasta, "config.json");
  const INDICE = path.join(pasta, "notas.json");
  return {
    pasta,
    pfxPath: path.join(pasta, "certificado.pfx"),
    config(denovo) {
      const p = padrao(), c = ler(CONFIG, p);
      if (!c || typeof c !== "object" || Array.isArray(c) || ["empresa", "nfe", "nfse"].some((k) => c[k] != null && (typeof c[k] !== "object" || Array.isArray(c[k])))) throw erroArquivoJson(CONFIG, "estrutura inválida");
      c.empresa = { ...c.empresa }; c.nfe = { ...p.nfe, ...c.nfe }; c.nfse = { ...p.nfse, ...c.nfse };
      // Só em memória (gravarConfig tira): o que falta confirmar, as declarações e as exceções, que vêm dos históricos.
      c.empresa.aConfirmar = aConfirmar(c.empresa);
      for (const h of Object.values(HISTORICOS)) {
        const { linhas, erro } = lerHistorico(pasta, h, c.empresa[h.marca]), atuais = {};
        // Outro computador pode ter gravado entre a leitura da Configuração e a do histórico: lê os dois de novo antes de recusar.
        if (erro && !denovo) return this.config(true);
        for (const l of linhas) atuais[l[h.chave]] = l.declaracao;
        c.empresa[h.lista] = Object.values(atuais).filter(Boolean); c.empresa[h.erro] = erro || "";
      }
      return c;
    },
    gravarConfig(c) {
      const empresa = { ...c.empresa }; delete empresa.aConfirmar;
      for (const h of Object.values(HISTORICOS)) { delete empresa[h.lista]; delete empresa[h.erro]; }
      gravar(CONFIG, { ...c, empresa });
    },
    salvarConfig(c) { comTravaArquivo(pasta, () => this.gravarConfig(c)); },
    // Lê, altera e grava a configuração sob a trava, sem apagar o que outro computador acabou de gravar.
    atualizarConfig(fn) { return comTravaArquivo(pasta, () => { const c = this.config(); const r = fn(c); this.gravarConfig(c); return r; }); },
    historico(tipo) { const h = HISTORICOS[tipo]; return lerHistorico(pasta, h, this.config().empresa[h.marca]).linhas; },
    // declaracao null = retirada. Só acrescenta: a linha anterior continua no arquivo. Histórico adulterado vai para outro nome
    // (não se apaga) e o novo começa citando o hash dele. montar(linhas) roda sob a trava, com o histórico atual.
    registrarHistorico(tipo, chave, montar, por, acao) {
      return comTravaArquivo(pasta, () => {
        const h = HISTORICOS[tipo], c = this.config(), f = path.join(pasta, h.arquivo + ".jsonl"); let { texto, linhas, erro } = lerHistorico(pasta, h, c.empresa[h.marca]), substitui;
        const declaracao = montar(linhas);
        if (!declaracao && !c.empresa[h.lista].some((d) => d[h.chave] === chave)) throw Object.assign(new Error(h.vazio), { usuario: true });
        if (erro) {
          if (texto) { substitui = { arquivo: `${h.arquivo}-recusado-${new Date().toISOString().replace(/\D/g, "")}.jsonl`, sha256: sha256(texto) }; fs.renameSync(f, path.join(pasta, substitui.arquivo)); }
          else substitui = { arquivo: "", sha256: "", perdido: c.empresa[h.marca] };
          texto = ""; linhas = [];
        }
        const ultima = linhas.at(-1), l = { n: linhas.length + 1, anterior: ultima?.hash || "", acao: acao || (declaracao ? "declarar" : "retirar"), [h.chave]: chave, por, em: new Date().toISOString(), declaracao, ...(substitui ? { substitui } : {}) };
        l.hash = hashLinha(l);
        c.empresa[h.marca] = { n: ultima?.n || 0, hash: ultima?.hash || "", pendente: { n: l.n, hash: l.hash } };
        this.gravarConfig(c);
        gravarTexto(f, texto + JSON.stringify(l) + "\n");
        c.empresa[h.marca] = { n: l.n, hash: l.hash };
        this.gravarConfig(c);
      });
    },
    notas() { const l = ler(INDICE, []); if (!Array.isArray(l) || l.some((n) => !n || typeof n !== "object" || Array.isArray(n) || typeof n.chave !== "string")) throw erroArquivoJson(INDICE, "o índice precisa ser uma lista de notas válida"); return l; },
    nota(chave) { return this.notas().find((n) => n.chave === chave); },
    salvarNota(reg) {
      comTravaArquivo(pasta, () => {
        const l = this.notas(); const i = l.findIndex((n) => n.chave === reg.chave);
        if (i >= 0) l[i] = { ...l[i], ...reg }; else l.unshift(reg);
        gravar(INDICE, l);
      });
    },
    // Pedido de confirmação (E0314 em produção): muda o pedido guardado na nota sob a trava de arquivo da empresa.
    // mudar(nota, pedido) devolve os campos novos do pedido ou lança erro; duas chamadas ao mesmo tempo (duplo clique,
    // dois computadores) passam uma de cada vez, e a segunda já vê o que a primeira gravou.
    mudarConfirmacao(id, mudar, extra = {}) {
      return comTravaArquivo(pasta, () => {
        const l = this.notas(); const n = l.find((x) => x.confirmacao && x.confirmacao.id === id);
        const campos = mudar(n, n && n.confirmacao);
        n.confirmacao = { ...n.confirmacao, ...campos };
        Object.assign(n, extra);
        gravar(INDICE, l);
        return JSON.parse(JSON.stringify(n));
      });
    },
    // Tomadores (clientes da empresa emitente), guardados a cada nota autorizada ou cadastrados à mão.
    tomadores() { const f = path.join(pasta, "tomadores.json"), l = ler(f, []); if (!Array.isArray(l) || l.some((t) => !t || typeof t !== "object" || Array.isArray(t) || !t.doc)) throw erroArquivoJson(f, "o cadastro precisa ser uma lista válida"); return l; },
    // Muda um tomador sob a trava da empresa: mudar(atual ou null) devolve o registro novo (ou null para não gravar).
    mudarTomador(doc, mudar) {
      doc = String(doc || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
      if (doc.length !== 11 && doc.length !== 14) return null;
      return comTravaArquivo(pasta, () => {
        const f = path.join(pasta, "tomadores.json"); const l = ler(f, []);
        const i = l.findIndex((x) => x.doc === doc);
        const novo = mudar(i >= 0 ? JSON.parse(JSON.stringify(l[i])) : null);
        if (!novo) return null;
        novo.doc = doc;
        if (i >= 0) l[i] = novo; else l.push(novo);
        l.sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"));
        gravar(f, l); return novo;
      });
    },
    excluirTomador(doc) { comTravaArquivo(pasta, () => { const f = path.join(pasta, "tomadores.json"); gravar(f, ler(f, []).filter((x) => x.doc !== doc)); }); },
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
    // Documentos de cada nota: <ambiente>/<ano>/<competência AAAA-MM>/<id da nota>/ (dps-tentativa-*.xml, dps-autorizada.xml, nfse.xml,
    // eventos, danfse.pdf). O dps.xml é das notas emitidas até 12/2026: guardava a primeira tentativa, mesmo recusada (use lerDps).
    // Cada arquivo é gravado uma única vez e tem o SHA-256 anotado em manifesto.json; o conteúdo fiscal nunca é reescrito.
    pastaNota(reg) {
      const comp = competenciaDe(reg);
      return path.join(pasta, Number(reg.tpAmb) === 1 ? "producao" : "homologacao", comp.slice(0, 4), comp, String(reg.chave));
    },
    salvarArquivo(reg, nome, conteudo) {
      const dir = this.pastaNota(reg); fs.mkdirSync(dir, { recursive: true });
      const buf = Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(String(conteudo), "utf8");
      const hash = sha256(buf);
      return comTravaArquivo(pasta, () => {
        const man = ler(path.join(dir, "manifesto.json"), {});
        let final = nome;
        if (man[nome] && man[nome].sha256 !== hash) {
          // Já existe um documento com esse nome e conteúdo diferente: o original fica como está e o novo ganha outro nome.
          if (Object.values(man).some((m) => m.sha256 === hash)) return path.join(dir, Object.keys(man).find((k) => man[k].sha256 === hash));
          const [base, ext] = [nome.replace(/\.[^.]+$/, ""), nome.match(/\.[^.]+$/)?.[0] || ""];
          final = `${base}-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}${ext}`;
        } else if (man[nome]) return path.join(dir, nome);
        const f = path.join(dir, final);
        fs.writeFileSync(f, buf, { flush: true }); // no disco de verdade antes de seguir: a DPS é gravada e só depois transmitida
        man[final] = { sha256: hash, bytes: buf.length, gravadoEm: new Date().toISOString() };
        gravar(path.join(dir, "manifesto.json"), man);
        return f;
      });
    },
    lerArquivo(reg, nome) {
      const f = path.join(this.pastaNota(reg), nome);
      if (fs.existsSync(f)) return fs.readFileSync(f);
      // Formato antigo (antes de 12/2026): notas/AAAA-MM/<id>-<tipo>.xml|pdf
      const antigo = path.join(NOTAS, String(reg.dhEmi || "").slice(0, 7), `${reg.chave}-${nome}`);
      return fs.existsSync(antigo) ? fs.readFileSync(antigo) : null;
    },
    manifesto(reg) { return ler(path.join(this.pastaNota(reg), "manifesto.json"), {}); },
    salvarXml(reg, tipo, xml) { return this.salvarArquivo(reg, `${tipo}.xml`, xml); },
    /**
     * A DPS da nota: { nome, xml, exata }. Numa nota autorizada é a transmitida que o governo autorizou, achada pela assinatura
     * que veio dentro da NFS-e (exata: true). Vale também para notas antigas, em que o dps.xml pode ser o de uma tentativa
     * recusada: nada é regravado. Sem essa assinatura para comparar: a definitiva, a tentativa autorizada, o dps.xml antigo ou a última tentativa.
     */
    lerDps(reg) {
      const assinatura = (x) => (String(x || "").match(/<SignatureValue[^>]*>([^<]+)</) || [])[1]?.replace(/\s+/g, "") || "";
      const daNota = assinatura((String(this.lerXml(reg, "nfse") || "").match(/<DPS[\s>][\s\S]*?<\/DPS>/) || [])[0]);
      const t = reg.tentativas || [], nomes = [...new Set(["dps-autorizada.xml", ...t.filter((x) => x.resultado === "autorizada").map((x) => x.arquivo), "dps.xml",
        ...t.map((x) => x.arquivo).reverse(), ...Object.keys(this.manifesto(reg)).filter((k) => /^dps.*\.xml$/.test(k))].filter(Boolean))];
      const docs = nomes.map((nome) => ({ nome, xml: this.lerArquivo(reg, nome)?.toString("utf8") })).filter((x) => x.xml);
      const certa = daNota && docs.find((x) => assinatura(x.xml) === daNota), doc = certa || docs[0];
      return doc ? { ...doc, exata: daNota ? !!certa : null } : null;
    },
    lerXml(reg, tipo) { const b = this.lerArquivo(reg, `${tipo}.xml`); return b ? b.toString("utf8") : null; },
    salvarPdf(reg, nome, buf) { return this.salvarArquivo(reg, `${nome}.pdf`, buf); },
    lerPdf(reg, nome) { return this.lerArquivo(reg, `${nome}.pdf`); },
    // Copia as notas do formato antigo para as pastas novas (sem apagar nada). Roda uma vez por empresa.
    migrar() {
      const marca = path.join(pasta, ".organizado-v2");
      if (fs.existsSync(marca)) return 0;
      let n = 0;
      for (const reg of this.notas()) {
        const mes = String(reg.dhEmi || "").slice(0, 7);
        const dirAntigo = path.join(NOTAS, mes);
        if (!mes || !fs.existsSync(dirAntigo)) continue;
        const extra = {};
        if (!reg.competencia) {
          const x = ["dps", "nfse", "nfe", "assinada"].map((t) => path.join(dirAntigo, `${reg.chave}-${t}.xml`)).find((f) => fs.existsSync(f));
          const dc = x && fs.readFileSync(x, "utf8").match(/<(?:\w+:)?dCompet>(\d{4}-\d{2})/);
          extra.competencia = dc ? dc[1] : mes;
        }
        const r2 = { ...reg, ...extra };
        for (const f of fs.readdirSync(dirAntigo)) {
          if (!f.startsWith(reg.chave + "-")) continue;
          this.salvarArquivo(r2, f.slice(reg.chave.length + 1), fs.readFileSync(path.join(dirAntigo, f)));
          n++;
        }
        if (extra.competencia) this.salvarNota({ chave: reg.chave, ...extra });
      }
      fs.writeFileSync(marca, new Date().toISOString());
      return n;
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
        const c = l.config(), e = c.empresa;
        return { id, nfseProcurador: c.nfse?.certificado === "procurador", nome: e.fantasia || e.razao || "Empresa sem nome", razao: e.razao || "", cnpj: e.cnpj || "", certificado: fs.existsSync(l.pfxPath), emiteTodoMes: e.emiteTodoMes === true };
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
    // Loja de qualquer empresa (para pesquisar e baixar documentos sem trocar a empresa selecionada).
    lojaDe(id) { return id && id !== ativaId ? lojaEmpresa(this.pastaDe(id)) : atual; },
    // Organiza as notas antigas nas pastas novas, empresa por empresa (cópia; os arquivos antigos ficam).
    migrarTodas() { let n = 0; for (const id of lista()) { try { n += lojaEmpresa(path.join(EMPRESAS, id)).migrar(); } catch (e) { console.error(`Não consegui organizar as notas de ${id}:`, e.message); } } return n; },
    cnpjEmUso(cnpj, exceto) {
      const so = (c) => String(c || "").toUpperCase().replace(/[^0-9A-Z]/g, "");
      cnpj = so(cnpj);
      return cnpj && this.empresas().find((e) => e.id !== exceto && so(e.cnpj) === cnpj);
    },
  };
  // Atalhos para a empresa selecionada.
  for (const k of ["config", "salvarConfig", "atualizarConfig", "historico", "registrarHistorico", "notas", "nota", "salvarNota", "salvarXml", "lerXml", "lerDps", "salvarPdf", "lerPdf", "salvarArquivo", "lerArquivo", "manifesto", "pastaNota", "mudarConfirmacao", "tomadores", "mudarTomador", "excluirTomador", "reservar", "avancar", "minimoLivre"]) loja[k] = (...a) => atual[k](...a);
  Object.defineProperty(loja, "pfxPath", { get: () => atual.pfxPath });
  return loja;
}
