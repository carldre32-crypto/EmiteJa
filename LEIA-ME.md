# EmiteJá

O EmiteJá emite **NFS-e** (serviço) pelo Emissor Nacional e **NF-e** (produto) direto na SEFAZ, usando o certificado A1 da empresa. É um programa só: não precisa instalar nada, não tem mensalidade e não depende do Claude.

## Abrir

1. Baixe o **EmiteJa-windows.zip** mais recente.
2. Clique com o botão direito no zip, escolha **Extrair tudo** e coloque a pasta **EmiteJa** onde o escritório guarda o programa (por exemplo, no servidor).
3. Dê dois cliques em **EmiteJa.bat**. Uma janela preta abre, e o EmiteJá aparece no navegador. Não precisa instalar nada: o Node.js portátil vai junto, na pasta `programa`.
4. Para fechar, clique em **Fechar EmiteJá** ou feche a janela preta.

Dica: clique com o botão direito em EmiteJa.bat e escolha **Enviar para → Área de trabalho (criar atalho)**. No atalho, em **Propriedades → Alterar ícone**, dá para escolher um ícone.

A pasta fica assim:

```
EmiteJa\
  EmiteJa.bat      ← abre o programa
  atualizar.bat    ← troca o programa por uma versão nova
  LEIA-ME.md
  programa\        ← node.exe e emiteja.cjs (o código do EmiteJá)
  dados\           ← empresas, certificados, senhas e notas (criada na primeira vez)
```

### Baixar direto do GitHub (sem zip pronto)

Também dá para usar o **Code → Download ZIP** do repositório no GitHub: extraia tudo e dê dois cliques em **EmiteJa.bat**. O código do programa já vem em `programa\emiteja.cjs`. Na primeira vez, o EmiteJa.bat baixa sozinho o Node portátil oficial (nodejs.org, cerca de 35 MB), confere a assinatura e guarda só o `node.exe` na pasta `programa`. Nada é instalado no Windows.

### Quem usava o EmiteJa.exe

Copie o **atualizar.bat** para a pasta onde está o EmiteJa.exe e dê dois cliques nele. Ele baixa o programa do GitHub, mantém a pasta `dados` e renomeia o EmiteJa.exe velho para EmiteJa-antigo.exe. Depois, abra pelo **EmiteJa.bat**.

## Atualizar para uma versão nova

Dê dois cliques em **atualizar.bat**. Ele busca a versão mais nova direto no GitHub e troca só os arquivos do programa.

- Na primeira vez, se o computador não tiver o Git, ele instala sozinho (pelo winget do Windows). Depois abre uma janela do GitHub para você entrar com a sua conta, porque o repositório é privado. Entre e, se ele pedir, rode o atualizar.bat de novo.
- A pasta `dados` (empresas, certificados, senhas e notas) e o `programa\node.exe` não são tocados. Nada que não esteja no GitHub é apagado.
- Funciona numa pasta que já tem o EmiteJá (inclusive a do antigo EmiteJa.exe, que é renomeado para EmiteJa-antigo.exe).
- Quem estiver com o EmiteJá aberto precisa fechar e abrir de novo para pegar a versão nova.

## Primeira vez: aba Configuração

1. **Certificado A1:** escolha o arquivo .pfx, digite a senha e clique em **Abrir certificado**. Nas próximas vezes, basta digitar a senha, que nunca fica gravada.
2. **Empresa:** razão social, CNPJ, inscrição estadual e endereço. Em "Regime", escolha **Simples Nacional**.
3. **NFS-e:** inscrição municipal, código de tributação nacional (6 dígitos, do item da LC 116) e alíquota de ISS do Simples. Confira os valores com o contador.
4. **NF-e:** CSOSN (normalmente 102), CFOP (normalmente 5102) e CST de PIS e COFINS. Também confira com o contador.
5. **Numeração:** se a empresa já emitiu notas por outro sistema, continue a partir do próximo número.
6. Clique em **Testar conexão com a SEFAZ**. A resposta deve ser "107 Serviço em Operação".

## NFS-e com procuração (certificado do escritório)

Para emitir a NFS-e de uma empresa-cliente com o certificado A1 do escritório, sem o certificado dela:

1. **A empresa autoriza o escritório (uma vez):** em servicos.receitafederal.gov.br > Controle de Acesso > Minhas Autorizações de Acesso > **Nova Autorização**, informa o CNPJ (ou CPF) do escritório, a validade e marca o serviço **NFS-e**. O escritório confirma na aba **Recebidas**.
2. **No EmiteJá:** em Configuração, no quadro "NFS-e com procuração", abra o .pfx do escritório (uma vez para todas as empresas) e, em cada empresa, escolha "o certificado do escritório (procuração)".

A nota continua saindo no CNPJ da empresa. Se a procuração não existir ou estiver vencida, o Emissor Nacional recusa com **E0718** ("Assinatura deve ser do emitente da DPS").

A **NF-e (produto) não aceita procuração**: a SEFAZ exige que a nota seja assinada com um certificado da própria empresa (mesma raiz de CNPJ; senão, rejeição 213).

## Teste antes de valer

Com **Homologação (teste)** selecionado no topo:
- a NFS-e vai para a "produção restrita" do Emissor Nacional;
- a NF-e vai para a homologação da SEFAZ.

Nenhuma dessas notas tem valor fiscal. Só mude para **Produção** depois que as notas de teste saírem autorizadas.

## Lote do mês (repetir as notas do mês passado)

Na aba **Lote do mês**, escolha o mês (vem marcado o mês passado) e clique em **Buscar notas do mês**. O EmiteJá traz as notas autorizadas daquele mês com cliente, serviço ou produtos e valores. Também dá para usar **Importar PDF ou XML…**: aceita o PDF do DANFSe (o da nota do Emissor Nacional) e XMLs de NFS-e ou NF-e, só da própria empresa. Com o certificado aberto, o EmiteJá usa a chave do PDF para baixar o XML oficial da nota; sem ele, lê o PDF e pede para você conferir.

Cada nota nova sai com a data de hoje e o próximo número. A competência da NFS-e anda um mês (outubro vira novembro), e o mês escrito na descrição também é trocado ("outubro/2026" vira "novembro/2026"). Confira, mude o que precisar, desmarque o que não for emitir e clique em **Revisar e emitir**. As notas vão uma de cada vez. Uma nota que já foi repetida aparece desmarcada, para não cobrar duas vezes.

## Base legal da reforma tributária (LC 214/2025)

A aba **Base legal (LC 214)** traz a Lei Complementar 214/2025 atualizada (com a LC 227/2026) dentro do EmiteJá, em PDF, e funciona sem internet. Pesquise por cClassTrib (ex.: 200052), por NBS (9 dígitos), por artigo ou por palavra (ex.: "contabilistas"). **Abrir no PDF** abre a lei já na página, com o trecho que fundamenta grifado em amarelo e sublinhado em vermelho, e um rótulo no rodapé dizendo qual é a redução.

Na validação de uma NFS-e (aba **Notas**, botão **Validar**), a conferência "IBS/CBS e base legal" diz se há redução, quanto e por quê, confere o CST e os percentuais com a tabela oficial, e avisa quando o NBS do serviço admite uma redução que a nota não usou. O botão **Ver base legal** abre o PDF no artigo.

A tabela de cClassTrib vem do IT 2025.002 v1.60 e da Calculadora da Receita. Para atualizar a lei ou a tabela, troque `assets/lc214/lc214.pdf` e rode `node scripts/gerar-lc214.mjs`.

## Onde ficam as notas

Tudo fica na pasta `dados`, ao lado do EmiteJa.bat. Cada empresa tem a própria pasta em `dados\empresas\<CNPJ>\`, com o certificado, a numeração e os XMLs (em `notas\AAAA-MM\`). Para trocar de empresa, use o campo "Emitindo por" no topo da tela; "+ Nova empresa" cadastra outra, e "Excluir esta empresa" (em Configuração) tira uma da lista, guardando os arquivos em `dados\excluidas\`. Se marcar "Lembrar a senha neste computador", o certificado abre sozinho; a senha fica cifrada pelo Windows e só funciona no seu login. **A lei pede que os XMLs sejam guardados por 5 anos**, então coloque a pasta `dados` no backup do OneDrive ou do Google Drive.

O DANFE (NF-e) e o DANFSe (NFS-e) abrem no navegador. Para mandar ao cliente, use **Imprimir ou salvar em PDF**.

## Se algo der errado

- **"Situação incerta":** o governo não respondeu a tempo. Abra **Notas emitidas** e clique em **Consultar** nessa nota antes de emitir outra.
- **"Recusou a nota":** aparece o código e o motivo. Corrija e emita de novo. O número não se perde.
- **Erro sobre "certificado do site":** me avise.
- **Cancelamento:** a NF-e só pode ser cancelada até 24 horas depois da autorização. Para a NFS-e, o prazo depende das regras do município.
