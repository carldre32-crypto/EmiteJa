# EmiteJá

Emissor de NF-e (modelo 55) para empresas de Belém/PA. A nota é enviada direto à SEFAZ, pela SEFAZ Virtual do Ambiente Nacional (SVAN), que atende o Pará, e assinada com o certificado A1 da própria empresa. O programa roda no computador e abre a tela no navegador. Não depende de serviço pago nem de servidor.

## Para usar (Windows)

1. Instale o [Node.js LTS](https://nodejs.org).
2. Aqui no GitHub, clique em **Code → Download ZIP** e extraia o arquivo.
3. Copie a pasta `EmiteJa` para **Documentos** e dê dois cliques em **Abrir EmiteJa.bat**.

O passo a passo completo está em [EmiteJa/LEIA-ME.md](EmiteJa/LEIA-ME.md).

## O que já faz

- Emitir NF-e em homologação (teste) e em produção, com confirmação extra antes de emitir uma nota real.
- Consultar a situação de uma nota e cancelá-la, até 24 horas depois da autorização.
- Gerar o DANFE para imprimir ou salvar em PDF, e baixar o XML.
- Controlar a numeração. Quando a SEFAZ não responde, a nota fica com "situação incerta" e nada novo é emitido até ela ser consultada, para não repetir números.
- Preencher o endereço a partir do CEP (ViaCEP).

NFS-e: ainda não. O caminho depende do regime tributário da empresa (Emissor Nacional para Simples/MEI, ou sistema próprio da prefeitura para Lucro Presumido/Real).

## Para desenvolver

```
npm install
npm run build   # gera dist/emiteja.mjs; copie para EmiteJa/emiteja.mjs
```

- `src/nfe.js`: monta o XML da NF-e 4.00. Validado contra os XSDs do PL_010b.
- `src/sefaz.js`: abre o certificado, assina o XML (RSA-SHA1, C14N) e faz as chamadas SOAP à SVAN.
- `src/danfe.js`: gera o DANFE em HTML, com código de barras Code 128C.
- `src/store.js`: guarda a configuração, a numeração e os XMLs em `dados/`.
- `src/server.js`: servidor local em 127.0.0.1. Só aceita pedidos com o token da sessão e com o Host local.
- `ui/index.html`: a tela.

O certificado e a pasta `dados/` nunca vão para o repositório (veja `.gitignore`).
