# Gera, a partir das planilhas oficiais da NFS-e Nacional (gov.br/nfse), com o SHA-256 de cada arquivo:
#  - src/anexo-viii.json: correlação oficial Item LC 116 x NBS x INDOP x cClassTrib (Anexo VIII v1.02, 26/10/2026),
#    resumida por NBS (os cClassTrib e os INDOP que o anexo relaciona a cada NBS) e por par item da LC 116 x NBS (o mesmo NBS
#    pode ter classificações diferentes conforme o item).
#  - src/cindop.json: códigos indicadores da operação (cIndOp) e vigência pelo Anexo I v1.02 (10/12/2026, aba
#    CÓDIGO_INDICADOR_OPERAÇÃO_IBS), mais as listas do Anexo VII v1.03 (coluna indNFSe) e do Anexo C v1.01 para
#    registrar onde as três fontes divergem.
#
# Uso (da raiz do projeto):
#   python3 scripts/gerar-anexos-rtc.py ANEXO_I.xlsx ANEXO_VII.xlsx ANEXO_VIII.xlsx ANEXO_C.xlsx
# Arquivos (link "@@download/file" de cada um):
#   Anexo I:    https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/anexo-i-sefin-adn-dps-nfse-snnfse-v1-02-20261210.xlsx
#   Anexo VII:  https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexovii-indop_ibscbs_v1-03-00-nt009.xlsx
#   Anexo VIII: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexo_viii-tabela-correlacao-v01-02-00-20261026.xlsx
#   Anexo C:    https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/anexo-c-indop-ibscbs-snnfse-v1.01.xlsx
import json, re, sys
from datetime import date
from xlsx_simples import linhas, sha256, texto, digitos

A1, A7, A8, AC = sys.argv[1:5]
hoje = date.today().isoformat()
PAG_ATUAL = "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual"
PAG_RTC = "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc"

def cabecalho(ls, rotulo):
    """Linha do cabeçalho (a primeira que tem o rótulo) e o mapa rótulo -> coluna."""
    for i, l in enumerate(ls):
        if any(texto(v).lower() == rotulo.lower() for v in l.values()):
            return i, {texto(v): k for k, v in l.items() if v is not None}
    raise SystemExit(f"cabeçalho '{rotulo}' não encontrado")

# ---------- Anexo VIII: NBS -> cClassTrib e INDOP ----------
ls = linhas(A8, "tabela geral")
i, cab = cabecalho(ls, "NBS")
cT, cN, cC, cI = cab["Item LC 116"], cab["NBS"], cab["cClassTrib"], cab["INDOP"]
nbs, itens, item = {}, {}, ""
for l in ls[i + 1:]:
    n, c, op = digitos(l.get(cN)), digitos(l.get(cC)), digitos(l.get(cI))
    item = digitos(l.get(cT)) or item  # célula mesclada: o item vale até o próximo
    if len(n) != 9: continue
    par = itens.setdefault(item, {}).setdefault(n, {"cClassTrib": set(), "indop": set()})
    if not c: continue
    for e in (par, nbs.setdefault(n, {"cClassTrib": set(), "indop": set()})):
        e["cClassTrib"].add(c.zfill(6))
        if op: e["indop"].add(op.zfill(6))
assert len(nbs) > 700 and nbs["113022100"]["cClassTrib"] == {"200052"}, nbs.get("113022100")
assert len(itens) > 200 and set(itens["1719"]) == {"113022100", "113022200", "113022300"}, itens.get("1719")
assert itens["1701"]["113031000"]["cClassTrib"] == {"000001"} and all(p["cClassTrib"] for i in itens.values() for p in i.values())
plano = lambda d: {k: {"cClassTrib": sorted(v["cClassTrib"]), "indop": sorted(v["indop"])} for k, v in sorted(d.items())}
anexo8 = {
    "fonte": {"documento": "Anexo VIII v1.02 da NFS-e Nacional (RTC): tabela de correlação Item LC 116 x NBS x INDOP x cClassTrib, aba \"tabela geral\"",
              "publicadoEm": "2026-10-26", "pagina": PAG_RTC, "arquivo": "anexo_viii-tabela-correlacao-v01-02-00-20261026.xlsx",
              "sha256": sha256(A8), "obtidoEm": hoje},
    "nbs": plano(nbs),
    "itens": {k: plano(v) for k, v in sorted(itens.items())},
}

# ---------- Anexo I v1.02: cIndOp e vigência ----------
ls = linhas(A1, "CÓDIGO_INDICADOR_OPERAÇÃO_IBS")
i, cab = cabecalho(ls, "Código indOp")
cCod = cab["Código indOp"]
cAtual = next(k for t, k in cab.items() if t.startswith("01/01/2026"))
cFut = next(k for t, k in cab.items() if t.lower().startswith("à partir") or t.lower().startswith("a partir"))
rotAtual = next(t for t in cab if t.startswith("01/01/2026"))
rotFut = next(t for t in cab if t.lower().startswith(("à partir", "a partir")))
cTipo, cLocal = cab["Tipo de Operação"], cab["Local do Fornecimento Indicado pela Calculadora"]
cod1 = {}
for l in ls[i + 1:]:
    c = digitos(l.get(cCod))
    if len(c) != 6: continue
    st = lambda v: {"V": "vale", "X": "não vale"}.get(texto(v).upper(), texto(v))
    cod1[c] = {"atual": st(l.get(cAtual)), "futuro": st(l.get(cFut)), "tipo": texto(l.get(cTipo)), "local": texto(l.get(cLocal))}
assert cod1["100301"]["atual"] == "vale", cod1.get("100301")
assert all(v["atual"] in ("vale", "não vale") and v["futuro"] in ("vale", "não vale") for v in cod1.values()), cod1

# ---------- Anexo VII v1.03: coluna indNFSe ----------
ls = linhas(A7, "cIndOp Public")
i, cab = cabecalho(ls, "Código indOp")
cod7 = {digitos(l.get(cab["Código indOp"])): texto(l.get(cab["indNFSe"])).upper() == "S" for l in ls[i + 1:] if len(digitos(l.get(cab["Código indOp"]))) == 6}

# ---------- Anexo C v1.01: só a lista de códigos ----------
codC = sorted({digitos(v) for l in linhas(AC, "IndOp") for v in l.values() if re.fullmatch(r"\d{6}", texto(v))})

cindop = {
    "fonte": {
        "principal": {"documento": "Anexo I v1.02 da NFS-e Nacional (DPS/NFS-e 1.02), aba CÓDIGO_INDICADOR_OPERAÇÃO_IBS",
                      "publicadoEm": "2026-12-10", "pagina": PAG_ATUAL, "arquivo": "anexo-i-sefin-adn-dps-nfse-snnfse-v1-02-20261210.xlsx",
                      "sha256": sha256(A1), "obtidoEm": hoje, "periodoAtual": rotAtual, "periodoFuturo": rotFut},
        "anexoVII": {"documento": "Anexo VII v1.03 (NT 009), tabela cIndOp, coluna indNFSe", "pagina": PAG_RTC,
                     "arquivo": "anexovii-indop_ibscbs_v1-03-00-nt009.xlsx", "sha256": sha256(A7), "obtidoEm": hoje},
        "anexoC": {"documento": "Anexo C v1.01 (indOp IBS/CBS)", "pagina": PAG_ATUAL,
                   "arquivo": "anexo-c-indop-ibscbs-snnfse-v1.01.xlsx", "sha256": sha256(AC), "obtidoEm": hoje},
    },
    "codigos": dict(sorted(cod1.items())),
    "anexoVII": sorted(c for c, s in cod7.items() if s),
    "anexoC": codC,
}

json.dump(anexo8, open("src/anexo-viii.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
json.dump(cindop, open("src/cindop.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"Anexo VIII: {len(nbs)} NBS; Anexo I: {len(cod1)} cIndOp; Anexo VII (NFS-e): {len(cindop['anexoVII'])}; Anexo C: {len(codC)}")
print("só no Anexo I:", sorted(set(cod1) - set(cindop["anexoVII"])), "| só no Anexo VII:", sorted(set(cindop["anexoVII"]) - set(cod1)))
print("Anexo I 'não vale' hoje:", sorted(c for c, v in cod1.items() if v["atual"] != "vale"))
