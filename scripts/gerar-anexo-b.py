# Gera src/anexo-b.json (lista nacional de serviços da NFS-e, aba LISTA.SERV.NAC.) a partir do Anexo B oficial.
# Uso: python3 scripts/gerar-anexo-b.py caminho/do/anexo-b.xlsx
# Arquivo oficial: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual
#   (anexo-b-nbs2-lista-servico-nacional-snnfse-v1.01-20260122.xlsx, link "@@download/file")
# Só biblioteca padrão: xlsx é um zip de XMLs.
import hashlib, json, re, sys, zipfile, xml.etree.ElementTree as ET
from datetime import date

ARQ = sys.argv[1]
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
z = zipfile.ZipFile(ARQ)
textos = [("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
          for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS)]
wb = ET.fromstring(z.read("xl/workbook.xml"))
rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
aba = next(s for s in wb.find("m:sheets", NS) if s.get("name") == "LISTA.SERV.NAC.")
alvo = rels[aba.get("{%s}id" % NS["r"])].lstrip("/")
alvo = alvo if alvo.startswith("xl/") else "xl/" + alvo

def valor(c):
    v = c.find("m:v", NS)
    if c.get("t") == "s": return textos[int(v.text)]
    if c.get("t") == "inlineStr": return "".join(t.text or "" for t in c.iter("{%s}t" % NS["m"]))
    return v.text if v is not None else None

codigos = {}
for linha in ET.fromstring(z.read(alvo)).iter("{%s}row" % NS["m"]):
    cel = {re.sub(r"\d", "", c.get("r")): valor(c) for c in linha.findall("m:c", NS)}
    cod, desc = cel.get("A"), cel.get("E")
    if cod is None or not re.fullmatch(r"\d+(\.0)?", str(cod).strip()): continue  # cabeçalho e linhas de item/subitem
    codigos[str(int(float(cod))).zfill(6)] = (desc or "").strip()

assert len(codigos) > 300 and "171901" in codigos and "990101" in codigos, len(codigos)

# Aba LISTA.NBS_v2.0: a tabela NBS que a regra E0316 do Anexo I usa ("código da lista NBS ... não existe").
# Só os códigos de 9 dígitos (os de nível mais alto, como 1.0402.2, não vão na DPS).
from xlsx_simples import linhas, digitos
nbs = sorted({digitos(l.get("A")) for l in linhas(ARQ, "LISTA.NBS_v2.0") if len(digitos(l.get("A"))) == 9})
assert len(nbs) > 900 and "113022100" in nbs, len(nbs)
fonte = {
    "documento": "Anexo B v1.01 da NFS-e Nacional (Lista de Serviço Nacional, aba LISTA.SERV.NAC.; NBS, aba LISTA.NBS_v2.0)",
    "publicadoEm": "2026-01-22",
    "pagina": "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual",
    "arquivo": "anexo-b-nbs2-lista-servico-nacional-snnfse-v1.01-20260122.xlsx",
    "sha256": hashlib.sha256(open(ARQ, "rb").read()).hexdigest(),
    "obtidoEm": date.today().isoformat(),
}
with open("src/anexo-b.json", "w", encoding="utf-8") as f:
    json.dump({"fonte": fonte, "codigos": dict(sorted(codigos.items())), "nbs": nbs}, f, ensure_ascii=False, indent=0)
print(len(codigos), "códigos;", len(nbs), "NBS;", fonte["sha256"])
