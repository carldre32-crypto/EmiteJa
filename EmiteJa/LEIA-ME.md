# EmiteJá: programa no seu computador

O EmiteJá emite NF-e direto na SEFAZ, usando o certificado A1 da empresa. Não depende do Claude, de mensalidade nem de servidor. O programa só roda enquanto você o deixa aberto.

## Instalar (uma vez só)

1. Instale o **Node.js LTS**: https://nodejs.org. Clique no botão verde, abra o instalador e vá em "Next" até terminar.
2. Copie a pasta **EmiteJa** para **Documentos**.
3. Opcional: clique com o botão direito em **Abrir EmiteJa.bat**, escolha **Enviar para → Área de trabalho (criar atalho)** e renomeie o atalho para "EmiteJá".

## Usar

1. Dê dois cliques em **Abrir EmiteJa.bat**. Uma janela preta abre, e o EmiteJá aparece no navegador.
2. **Na primeira vez**, abra a aba **Configuração** e faça o seguinte:
   - Escolha o arquivo **.pfx** do certificado A1 e digite a senha. Depois clique em **Abrir certificado**.
   - Preencha os dados da empresa e os impostos padrão. Peça ao contador o CSOSN ou CST, o CFOP e os CSTs de PIS e COFINS.
   - Em **Numeração**, se a empresa já emitiu NF-e por outro sistema, coloque o próximo número a partir de onde parou.
   - Clique em **Testar conexão com a SEFAZ**. Se a resposta for **107 Serviço em Operação**, está tudo certo.
3. **Nas outras vezes**, basta digitar a senha do certificado. Por segurança, ela não fica gravada.
4. Para emitir, preencha a aba **Emitir NF-e**, clique em **Revisar** e depois em **Emitir**. Ao digitar o CEP do cliente, o endereço é preenchido sozinho.
5. Ao terminar, clique em **Fechar EmiteJá** ou feche a janela preta.

**Teste primeiro em Homologação.** Essas notas não têm valor fiscal. Só mude para **Produção** quando a nota de teste sair autorizada.

## Onde ficam as notas

Tudo fica na pasta `EmiteJa\dados`:
- `notas\AAAA-MM\` guarda os XMLs de cada nota. **A lei pede que esses XMLs sejam guardados por 5 anos.** Coloque a pasta `dados` no backup, por exemplo sincronizada com o Google Drive ou o OneDrive.
- `certificado.pfx` é uma cópia do seu certificado. Proteja o computador com senha.

O DANFE abre no navegador. Para mandar ao cliente, use **Imprimir ou salvar em PDF**.

## Se algo der errado

- **"Situação incerta"**: a SEFAZ não respondeu a tempo. Abra **Notas emitidas** e clique em **Consultar** nessa nota antes de emitir outra. Isso evita usar o mesmo número duas vezes.
- **"A SEFAZ recusou a nota"**: aparece o código e o motivo, por exemplo um NCM errado. Corrija e emita de novo. O número não se perde.
- **Erro sobre "certificado do site da SEFAZ"**: o Windows não reconheceu o certificado do site do governo. Me avise que eu resolvo.
- **Primeira emissão recusada por credenciamento**: a inscrição estadual precisa estar habilitada para NF-e na SEFA-PA. O contador resolve isso no portal da SEFA.
- **Cancelamento**: só é aceito até 24 horas depois da autorização.
