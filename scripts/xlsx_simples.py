# Leitor mínimo de .xlsx (só biblioteca padrão: o xlsx é um zip de XMLs), para os scripts que geram as tabelas oficiais.
# linhas(arquivo, aba) devolve as linhas como dict {"A": valor, "B": valor, ...}; células mescladas repetem o valor
# da primeira célula em toda a área (as planilhas da NFS-e mesclam item e NBS em várias linhas).
import hashlib, re, zipfile, xml.etree.ElementTree as ET

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}

def sha256(arquivo):
    return hashlib.sha256(open(arquivo, "rb").read()).hexdigest()

def _col(ref):
    return re.sub(r"\d", "", ref)

def _num(col):
    n = 0
    for ch in col: n = n * 26 + ord(ch) - 64
    return n

def _letra(n):
    s = ""
    while n: n, r = divmod(n - 1, 26); s = chr(65 + r) + s
    return s

def linhas(arquivo, aba):
    z = zipfile.ZipFile(arquivo)
    textos = []
    if "xl/sharedStrings.xml" in z.namelist():
        textos = ["".join(t.text or "" for t in si.iter("{%s}t" % NS["m"]))
                  for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS)]
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    folha = next(s for s in wb.find("m:sheets", NS) if s.get("name") == aba)
    alvo = rels[folha.get("{%s}id" % NS["r"])].lstrip("/")
    raiz = ET.fromstring(z.read(alvo if alvo.startswith("xl/") else "xl/" + alvo))

    def valor(c):
        v = c.find("m:v", NS)
        if c.get("t") == "s": return textos[int(v.text)]
        if c.get("t") == "inlineStr": return "".join(t.text or "" for t in c.iter("{%s}t" % NS["m"]))
        return v.text if v is not None else None

    grade = {}
    for linha in raiz.iter("{%s}row" % NS["m"]):
        n = int(linha.get("r"))
        grade[n] = {_col(c.get("r")): valor(c) for c in linha.findall("m:c", NS)}
    for m in raiz.iter("{%s}mergeCell" % NS["m"]):
        a, b = m.get("ref").split(":")
        c0, r0, c1, r1 = _num(_col(a)), int(re.sub(r"\D", "", a)), _num(_col(b)), int(re.sub(r"\D", "", b))
        v = grade.get(r0, {}).get(_letra(c0))
        for r in range(r0, r1 + 1):
            for c in range(c0, c1 + 1):
                grade.setdefault(r, {})[_letra(c)] = v
    return [grade[n] for n in sorted(grade)]

def texto(v):
    return re.sub(r"\s+", " ", str(v)).strip() if v is not None else ""

def digitos(v):
    return re.sub(r"\D", "", str(v)) if v is not None else ""
