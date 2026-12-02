// Baixa as raízes da ICP-Brasil para embutir no programa (usado no build).
import fs from "node:fs";
import { X509Certificate } from "node:crypto";

const versoes = ["v5", "v10", "v11", "v12"];
const pems = [];
for (const v of versoes) {
  for (const base of ["https://acraiz.icpbrasil.gov.br", "http://acraiz.icpbrasil.gov.br"]) {
    try {
      const r = await fetch(`${base}/credenciadas/RAIZ/ICP-Brasil${v}.crt`, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      const x = new X509Certificate(buf);
      if (!/ICP-Brasil/i.test(x.subject) || x.subject !== x.issuer) throw new Error("não é uma raiz da ICP-Brasil: " + x.subject);
      pems.push(x.toString().trim());
      console.log(`ICP-Brasil ${v}: ${x.subject.replace(/\n/g, ", ")} · SHA-256 ${x.fingerprint256}`);
      break;
    } catch (e) {
      console.warn(`Falha ao baixar ICP-Brasil ${v} de ${base}: ${e.message}`);
    }
  }
}
fs.writeFileSync("certs/icp-brasil.pem", pems.join("\n") + "\n");
console.log(`${pems.length} raízes gravadas em certs/icp-brasil.pem`);
