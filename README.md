# EmiteJá

Emissor de NF-e (modelo 55) para empresas de Belém/PA. A nota é enviada direto à SEFAZ, pela SEFAZ Virtual do Ambiente Nacional (SVAN), que atende o Pará, e assinada com o certificado A1 da própria empresa. O programa roda no computador e abre a tela no navegador. Não depende de serviço pago nem de servidor.

## Para usar (Windows)

Baixe o **EmiteJa-windows.zip** em [Releases](../../releases), extraia e abra o **EmiteJa.bat**. Não precisa instalar o Node.js: o pacote leva um node.exe portátil na pasta `programa`. O passo a passo está no [LEIA-ME](LEIA-ME.md).

## O que já faz

- **NFS-e** pelo Sistema Nacional (Emissor Nacional / SEFIN; DPS 1.02 nos dois ambientes; produção no endereço novo /v2): emitir, consultar, cancelar, copiar escolhendo os campos e gerar o DANFSe v2.0. Belém usa esse sistema para ME/EPP do Simples desde 01/11/2026. Prévia e conferência IBS/CBS informativas (não vão na nota).
- **NF-e** 4.00 direto na SEFAZ Virtual do Ambiente Nacional (SVAN), que atende o Pará: emitir, consultar, cancelar e gerar o DANFE.
- Ambiente de teste, que é a homologação ou produção restrita, e produção com confirmação extra.
- Controle de numeração. Uma nota sem resposta fica com "situação incerta" e bloqueia novas emissões até ser consultada, para não repetir números.
- Endereço preenchido pelo CEP (ViaCEP).

## Para desenvolver

```
npm install
npm run build   # gera programa/emiteja.cjs (fica no repositório: rode e commite a cada mudança no src)
npm start       # abre o EmiteJá a partir do código
npm run testar  # build + todos os testes (sem internet; o Emissor Nacional é simulado)
node scripts/conferir-programa.mjs  # confere se programa/emiteja.cjs corresponde ao código-fonte
```

- `src/nfe.js`: monta o XML da NF-e 4.00. Validado contra os XSDs do PL_010b.
- `src/sefaz.js`: abre o certificado, assina o XML (RSA-SHA1, C14N) e faz as chamadas SOAP à SVAN.
- `src/danfe.js`: gera o DANFE em HTML, com código de barras Code 128C.
- `src/nfse.js`: monta a DPS, assina com RSA-SHA256 e fala com a API do Emissor Nacional (mTLS).
- `src/danfse.js`: DANFSe v2.0 (NT 008/2026) em HTML, só com dados do XML autorizado.
- `src/nfse-visualizar.js`: desenha a DPS no DANFSe antes do envio (só leitura).
- `src/envio.js`: tentativas de envio e confirmação do E0314. `src/simulado.js`: Emissor Nacional simulado (só testes, três travas).
- `src/cadastro.js`: origem e data por campo, sugestões. `src/copia.js`: cópia personalizada.
- `src/ibscbs.js` e `src/ibscbs-previa.js`: alíquotas por vigência, conferência e prévia IBS/CBS (informativa).
- `src/store.js`: guarda configuração, numeração, certificado e XMLs de cada empresa em `dados/empresas/<id>/` (e migra o formato antigo de uma empresa só).
- `src/server.js`: servidor local em 127.0.0.1. Só aceita pedidos com o token da sessão e com o Host local.
- `ui/index.html`: a tela.

O certificado e a pasta `dados/` nunca vão para o repositório (veja `.gitignore`).

O pacote do Windows é gerado pelo GitHub Actions (`.github/workflows/windows.yml`): `EmiteJa.bat` + `programa/node.exe` (Node portátil, sem instalar) + `programa/emiteja.cjs` (o código empacotado pelo esbuild). Atualizar é só trocar o `emiteja.cjs`. O build embute as raízes da ICP-Brasil (`scripts/baixar-icp.mjs`), que é a cadeia usada nos sites do governo.
