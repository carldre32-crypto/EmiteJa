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

Na primeira abertura, o login atual do Windows é cadastrado como administrador. Cadastre os demais usuários em Configuração > Usuários e mantenha pelo menos um administrador ativo. Se a lista de usuários ficar ausente, vazia ou danificada depois da inicialização, o acesso é bloqueado; restaure os dados íntegros ou peça ao suporte para recuperar `dados\usuarios.json` antes de continuar.

1. **Certificado A1:** escolha o arquivo .pfx, digite a senha e clique em **Abrir certificado**. Nas próximas vezes, basta digitar a senha. A senha só fica guardada se você marcar **Lembrar a senha neste computador**: aí ela é cifrada pelo Windows (DPAPI), presa ao seu login, e não serve em outro computador nem em outro usuário. A senha e a chave privada nunca são gravadas em texto, nem nos registros.
2. **Empresa:** razão social, CNPJ, inscrição estadual e endereço. Em "Regime", escolha **Simples Nacional**.
3. **NFS-e:** inscrição municipal, código de tributação nacional (6 dígitos, do item da LC 116) e alíquota de ISS do Simples. Confira os valores com o contador. Preencha também:
   - **Município (código IBGE)** da empresa. Empresa nova já vem com Belém (1501402). Sem esse código, a tela mostra o local da prestação como "Não informado", mas a nota segue usando 1501402.
   - **Telefone e e-mail**: saem na nota (grupo do prestador) e aparecem no DANFSe.
   - **Código de tributação municipal** e **NBS**, se o contador indicar.
   - **IBS/CBS (reforma tributária)**: CST, cClassTrib e indicador da operação (cIndOp). A classificação é decisão do contador; o EmiteJá só confere com a tabela oficial. Regras na emissão (avulsa, cópia e lote), pelo cronograma oficial (Ato Conjunto RFB/CGIBS nº 4/2026, art. 1º, III e § 1º, com a redação do Ato Conjunto nº 7/2026), contado pela competência da nota:
     - **Vazio antes da data obrigatória:** a nota só sai se você confirmar que vai sem o grupo; a confirmação fica gravada na nota. Nota autorizada não quer dizer imposto em ordem.
     - **Vazio a partir da data obrigatória:** a emissão é bloqueada. Simples Nacional (e MEI): 01/01/2027; subitens 1.03, 1.05, 1.09, 16.01 e plataforma digital: 01/03/2027. Fora do Simples: serviços da lista da LC 116, 01/10/2026; 1.03, 1.05, 1.09, 16.01 e plataforma digital, 01/03/2027; fornecimentos fora da lista, 01/01/2027.
     - **Preenchido:** é conferido por inteiro e bloqueia se houver erro: CST e cClassTrib juntos, CST que combina com o cClassTrib, cClassTrib de uso em NFS-e, NBS obrigatório e que admite o cClassTrib, cIndOp com 6 dígitos, competência a partir de 01/2026.
     - **Código do serviço ausente ou inválido** (sem 6 dígitos, item fora de 01 a 40 e 99, subitem ou desdobro 00): o EmiteJá não decide a obrigatoriedade sozinho e a nota sem grupo não sai. Limite: o EmiteJá não tem o Anexo B inteiro, então um subitem que não existe dentro dos itens 01 a 40 só é recusado pelo Emissor Nacional.
     - **Sem indicador da operação (cIndOp):** o XSD 1.02 aceita o grupo sem ele, mas o EmiteJá não o dá por válido sozinho: pede confirmação daquela nota. Com ele, precisa ter 6 dígitos.
     - **Classificação da própria nota** (substituição) manda sobre a da Configuração e nunca é completada com ela. Incompleta ou vazia com a Configuração preenchida: a nota não sai.
     - **Confirmação:** vale só para aquela nota, com aqueles dados. Se a nota, a Configuração ou o ambiente mudar, ela para e pede de novo. No lote, cada NFS-e aparece com a sua situação e a sua caixa de confirmação; as não marcadas não saem e as outras seguem.
     - **Plataforma digital:** marque na Configuração se for o caso; muda a data.
     - **Tabelas oficiais usadas:** CST e cClassTrib do IT 2025.002 v1.60 (22/06/2026, Portal Nacional da NF-e); NBS x cClassTrib da Calculadora de Tributos da RFB, módulo offline V0059 (30/09/2026). Vêm do pacote `@sinete/ibs-cbs-dados` 2026.9.3, que fixa cada fonte por sha256, e são gravadas em `src/lc214-dados.json` por `scripts/gerar-lc214.mjs` (data em `geradoEm`). Há versão mais nova da Calculadora (V0073); atualizar = trocar o pacote e rodar o script.
     - A tela de emissão lista o que falta na Configuração, item por item, e diz o que só é aviso e o que impede a emissão.
4. **NF-e:** CSOSN (normalmente 102), CFOP (normalmente 5102) e CST de PIS e COFINS. Também confira com o contador.
5. **Numeração:** se a empresa já emitiu notas por outro sistema, continue a partir do próximo número.
6. Clique em **Testar conexão com a SEFAZ**. A resposta deve ser "107 Serviço em Operação".

## NFS-e com procuração (certificado do escritório)

Para emitir a NFS-e de uma empresa-cliente com o certificado A1 do escritório, sem o certificado dela:

1. **A empresa autoriza o escritório (uma vez):** em servicos.receitafederal.gov.br > Controle de Acesso > Minhas Autorizações de Acesso > **Nova Autorização**, informa o CNPJ (ou CPF) do escritório, a validade e marca o serviço **NFS-e**. O escritório confirma na aba **Recebidas**.
2. **No EmiteJá:** em Configuração, no quadro "NFS-e com procuração", abra o .pfx do escritório (uma vez para todas as empresas) e, em cada empresa, escolha "o certificado do escritório (procuração)".

A nota continua saindo no CNPJ da empresa. Se a procuração não existir ou estiver vencida, o Emissor Nacional recusa com **E0718** ("Assinatura deve ser do emitente da DPS").

A **NF-e (produto) não aceita procuração**: a SEFAZ exige que a nota seja assinada com um certificado da própria empresa (mesma raiz de CNPJ; senão, rejeição 213).

## Emitir uma NFS-e (tela em cinco seções)

A aba **Serviço (NFS-e)** é dividida em cinco seções. Clique no título para abrir ou fechar; o resumo ao lado do título mostra o que já está preenchido. O computador lembra quais seções você deixa abertas (vale para todas as empresas e não muda nenhum campo).

1. **Dados da operação:** competência, valor, descrição e informações complementares. A data de emissão é a hora do envio.
2. **Tomador e serviço:** o cliente (escolha um cadastrado ou digite) e o código de tributação nacional. O código municipal e o NBS aparecem só para conferir (vêm da Configuração ou da nota copiada).
3. **Tributação municipal e federal:** alíquota e retenção do ISS. PIS/COFINS/CSLL e retenções federais aparecem só para conferir (veja "Limitações").
4. **IBS/CBS:** o "Imposto previsto" e a **Prévia IBS/CBS**. A prévia é só informativa e **não vai na nota**: mostra base, redução do cClassTrib, alíquotas da competência e valores, e marca o que falta (**Falta**), o que é incerto (**Incerto**), o que depende do contador (**Contador**) e o que não combina com a tabela (**Divergente**). "Completa" só aparece quando tudo foi conferido.
5. **Destinatário e local:** só conferência (destinatário = o próprio tomador; local da prestação; o município de incidência é o governo que define).

Clique em **Revisar e emitir NFS-e**, confira o resumo e confirme.

### Copiar uma nota (cópia personalizada)

Em **Notas**, o botão **Copiar** abre "Escolher o que copiar": marque só os grupos que quer trazer (descrição, valor, informações complementares, retenção e alíquota do ISS, códigos do serviço, local, tomador). A competência é sempre a nova (obrigatória). A classificação IBS/CBS nunca é copiada: vem da Configuração. O tomador vem do cadastro atual; se algum campo do cadastro estiver vazio, ele fica vazio e aparece um aviso. A nota original e os XMLs dela não mudam. Uma nota que já foi copiada só sai de novo se você confirmar.

### Cadastro de clientes (tomadores) e da empresa

Cada campo guarda **de onde veio e quando** (digitado, consulta pública, nota autorizada, importação). Uma NFS-e autorizada só **preenche o que está vazio**; se o dado da nota for diferente do cadastro, vira uma **sugestão** para você aceitar ou recusar (aba **Clientes**, ou Configuração para a empresa). Nada é trocado sozinho, e uma nota mais antiga nunca passa por cima de um dado mais novo. Tomadores de uma empresa não aparecem na outra.

### Recusa E0314 (código municipal) e tentativas de envio

Cada tentativa de envio fica registrada na nota, com o XML enviado (dps-1.xml, dps-2.xml…), sem regravar nada.

- **Homologação (teste):** se o governo recusar o código de tributação municipal (E0314), o EmiteJá reenvia sem ele, avisa e registra.
- **Produção:** o EmiteJá **para** e mostra um cartão. Só reenvia sem o código se você confirmar aquela emissão específica. A confirmação vale uma vez, só para aquela DPS, aquela empresa e aquela pasta de dados, e vence se não for usada.

**Resposta sem resultado confirmado (proteção contra nota em duplicidade).** Se o governo não responde, ou responde com erro 502/503, uma página HTML ou qualquer coisa que não seja a NFS-e ou a lista de erros dele, o EmiteJá **não** trata a nota como recusada: ela fica **pendente** ("resultado indeterminado"), o XML enviado fica guardado e **nada é reenviado**. Enquanto houver nota pendente, nenhuma NFS-e nova daquela empresa e ambiente sai: ao clicar em Emitir, o EmiteJá primeiro consulta o Emissor Nacional, mostra o que aconteceu com a nota anterior (autorizada ou não recebida) e para, para você decidir. Você também pode clicar em **Consultar** na nota. Se o governo disser que o número já existe (E0014) e o próprio EmiteJá já tinha enviado aquele número, o EmiteJá não pula para o seguinte: a nota fica pendente até a consulta.

**Certificado fora da validade.** Certificado vencido (ou que ainda não começou a valer) abre, mas a emissão e o cancelamento ficam bloqueados, com aviso vermelho no topo e a data na Configuração. A validade é conferida ao clicar em Emitir e de novo logo antes de transmitir. Senha errada e arquivo que não é .pfx têm mensagens próprias.

## Notas emitidas (aba Notas)

Para cada nota: **DANFSe** (abre o documento), **XML**, **PDF**, **ZIP** (XML + PDF), **Validar** (confere a nota com as regras e a LC 214) e **Conferir IBS/CBS** (refaz a prévia com o que foi enviado e mostra, lado a lado com a nota, o que é igual e o que é diferente). Nenhum desses botões muda a nota ou o XML, e nenhum transmite nada.

### DANFSe

Desde 03/08/2026 o governo não gera mais o PDF da NFS-e: o EmiteJá monta o DANFSe (leiaute v2.0 da NT 008/2026) a partir do XML autorizado, sem inventar dado. Campo que não existe no XML sai com "-". Telefone e e-mail do prestador são os que foram na nota (não os do Cadastro Nacional). No ambiente de teste aparece "SEM VALIDADE JURÍDICA". O PDF é guardado junto da nota na primeira vez em que é gerado; um PDF já guardado não é refeito.

## Teste antes de valer

Com **Homologação (teste)** selecionado no topo:
- a NFS-e vai para a "produção restrita" do Emissor Nacional;
- a NF-e vai para a homologação da SEFAZ.

Nenhuma dessas notas tem valor fiscal. Só mude para **Produção** depois que as notas de teste saírem autorizadas.

Atenção: o ambiente de teste (Produção Restrita) tem calculado IBS/CBS com os parâmetros de 2027 (IBS 0,05% + 0,05%, CBS 11,2%) mesmo em competência de 2026. Na produção, 2026 usa IBS 0,1% e CBS 0,9%. Essa diferença é do governo, não do EmiteJá; a conferência IBS/CBS marca como "ambiente".

Versões da nota: o EmiteJá usa a DPS 1.02 nos dois ambientes. Produção vai para o endereço novo `sefin.nfse.gov.br/v2` (o antigo `/SefinNacional` será desligado pelo governo); o teste vai para a Produção Restrita (`sefin.producaorestrita.nfse.gov.br`, que não tem /v2). A tela mostra o endereço e a versão antes de emitir. Se o governo recusar a versão ou o leiaute (E1235), o EmiteJá **não troca sozinho**: para e mostra o erro. Empresa do Simples no regime regular ou híbrido do IBS/CBS fica bloqueada em produção até a Release 4 (24/12/2026), porque o leiaute 1.02 de produção ainda não tem o campo. Cancelamento sem resposta confirmada fica como "cancelamento pendente": nada é reenviado; use "Consultar" na nota.

## Lote do mês (repetir as notas do mês passado)

Na aba **Lote do mês**, escolha o mês (vem marcado o mês passado) e clique em **Buscar notas do mês**. O EmiteJá traz as notas autorizadas daquele mês com cliente, serviço ou produtos e valores. Também dá para usar **Importar PDF ou XML…**: aceita o PDF do DANFSe (o da nota do Emissor Nacional) e XMLs de NFS-e ou NF-e, só da própria empresa. Com o certificado aberto, o EmiteJá usa a chave do PDF para baixar o XML oficial da nota; sem ele, lê o PDF e pede para você conferir.

Cada nota nova sai com a data de hoje e o próximo número. A **competência das novas NFS-e é obrigatória** e é exatamente a que você escolher em "Competência das novas NFS-e" (não é tirada da nota antiga). Se a opção estiver marcada, o mês escrito na descrição e nas observações é atualizado ("outubro/2026" vira "novembro/2026"). Em "Escolher o que copiar" você marca os grupos que vêm da nota antiga, como na cópia avulsa. Confira, mude o que precisar, desmarque o que não for emitir e clique em **Revisar e emitir**. As notas vão uma de cada vez. Uma nota que já foi repetida aparece desmarcada e só sai de novo se você marcar e confirmar, para não cobrar duas vezes.

## Base legal da reforma tributária (LC 214/2025)

A aba **Base legal (LC 214)** traz a Lei Complementar 214/2025 atualizada (com a LC 227/2026) dentro do EmiteJá, em PDF, e funciona sem internet. Pesquise por cClassTrib (ex.: 200052), por NBS (9 dígitos), por artigo ou por palavra (ex.: "contabilistas"). **Abrir no PDF** abre a lei já na página, com o trecho que fundamenta grifado em amarelo e sublinhado em vermelho, e um rótulo no rodapé dizendo qual é a redução.

Na validação de uma NFS-e (aba **Notas**, botão **Validar**), a conferência "IBS/CBS e base legal" diz se há redução, quanto e por quê, confere o CST e os percentuais com a tabela oficial, e avisa quando o NBS do serviço admite uma redução que a nota não usou. O botão **Ver base legal** abre o PDF no artigo.

A tabela de cClassTrib vem do IT 2025.002 v1.60 e da Calculadora da Receita. Para atualizar a lei ou a tabela, troque `assets/lc214/lc214.pdf` e rode `node scripts/gerar-lc214.mjs`.

## Backup e recuperação dos XMLs

**A lei pede que os XMLs sejam guardados por 5 anos.** Em **Configuração > Backup**, escolha uma pasta de destino (outro disco, pendrive, servidor ou pasta sincronizada com OneDrive/Google Drive) e clique em **Fazer backup agora** (ou deixe marcado "Fazer sozinho uma vez por dia, ao abrir o EmiteJá"). O backup copia só o que é novo ou mudou, **nunca apaga nada no destino** e, no fim, confere os documentos fiscais pelos hashes dos manifestos e os arquivos JSON operacionais por um registro de integridade. Use **Conferir backup existente** para verificar uma cópia já feita. **Uma cópia íntegra nunca é trocada por um XML danificado:** antes de copiar um documento da nota, o backup confere o SHA-256 dele na pasta de dados; se não bater com o manifesto, o arquivo não vai e a cópia boa do backup fica (aparece um aviso). Quando um JSON operacional muda, a versão anterior é preservada com o final `.anterior-<data>`. Um manifesto que perdeu registros também não substitui o do backup. Senhas lembradas não vão para o backup (só funcionam no login de quem salvou).

Para recuperar: feche o EmiteJá, confira o backup em Configuração > Backup, e só então copie a pasta `dados` do backup para o lugar da pasta `dados` (ao lado do EmiteJa.bat) e abra de novo. Cada nota tem um `manifesto.json` com o SHA-256 de cada arquivo; o backup também mantém hashes dos JSON operacionais para ajudar a detectar corrupção. Faça uma cópia da pasta `dados` atual antes de substituir qualquer arquivo.

Os XMLs nunca são regravados: se chegar um documento diferente com o mesmo nome, o original fica e o novo ganha outro nome.

## Onde ficam as notas

Tudo fica na pasta `dados`, ao lado do EmiteJa.bat. Cada empresa tem a própria pasta em `dados\empresas\<CNPJ>\`, com o certificado, a numeração e os XMLs (em `notas\AAAA-MM\`). Para trocar de empresa, use o campo "Emitindo por" no topo da tela; "+ Nova empresa" cadastra outra, e "Excluir esta empresa" (em Configuração) tira uma da lista, guardando os arquivos em `dados\excluidas\`. Se marcar "Lembrar a senha neste computador", o certificado abre sozinho; a senha fica cifrada pelo Windows e só funciona no seu login. **A lei pede que os XMLs sejam guardados por 5 anos**, então coloque a pasta `dados` no backup do OneDrive ou do Google Drive.

O DANFE (NF-e) e o DANFSe (NFS-e) abrem no navegador. Para mandar ao cliente, use **Imprimir ou salvar em PDF**.

## Limitações conhecidas (dezembro/2026)

- **Compatibilidade com a produção da NFS-e não está comprovada.** A DPS 1.02 do EmiteJá passa no XSD 1.02 oficial (08/12/2026), mas nenhuma nota real foi emitida pelo EmiteJá no /v2 ainda. A primeira emissão real deve ser acompanhada.
- **Retenções federais (IRRF, CP, CSLL, PIS/COFINS retidos):** não estão na tela. Para optante do Simples a nota vai com "PIS/COFINS/CSLL não retidos" (padrão aceito pelo governo). Regras de retenção são uma etapa separada e dependem de aprovação do responsável contábil.
- **Intermediário:** não incluído (o grupo nunca foi testado no governo).
- **Classificação IBS/CBS por serviço (etapa 4b):** ainda não feita. Hoje a classificação vem da Configuração da empresa (ou da nota copiada no lote/substituição), igual para todos os serviços.
- **Prévia IBS/CBS:** não calcula isenção, imunidade, suspensão, diferimento e outros tratamentos especiais, nem MEI; fora do Simples a base não desconta ISS e PIS/COFINS. A CBS de 2027/2028 (11,2%) é provisória até a resolução do Senado.
- **Código municipal, NBS e local da prestação** não são editáveis por nota na tela (vêm da Configuração ou da cópia).
- **NF-e:** a homologação na SEFAZ (SVAN) ainda não foi testada.
- **Testes no Windows real** (atualizar.bat, senha lembrada, PDF pelo Edge, backup) ainda precisam ser feitos no escritório.

## Como foi testado

Todos os testes automáticos (`npm run testar`) rodam sem internet: o Emissor Nacional é **simulado** no próprio computador e **nenhuma NFS-e foi transmitida** durante o desenvolvimento e os testes desta versão. O simulado só liga com três condições juntas (variável de modo de teste, endereço 127.0.0.1 e pasta de dados temporária); o EmiteJa.bat não liga nenhuma delas. Os dados reais usados para conferência (notas 8, 9 e 55) foram só lidos.

## Se algo der errado

- **"Situação incerta" ou "Resultado indeterminado":** o governo não respondeu, ou respondeu algo que não confirma o resultado. A NFS-e pode ter sido gerada. Abra **Notas emitidas** e clique em **Consultar** nessa nota (ou clique em Emitir: o EmiteJá consulta antes e para). Não emita a mesma operação de novo antes disso.
- **"O certificado digital venceu":** renove o certificado e abra o novo em Configuração. As notas antigas continuam lá.
- **"Recusou a nota":** aparece o código e o motivo. Corrija e emita de novo. O número não se perde.
- **Erro sobre "certificado do site":** me avise.
- **Recusa E0314 em produção:** veja o cartão na tela; só confirme o reenvio sem o código municipal se o contador concordar.
- **Diferença de IBS/CBS no teste:** normal (o ambiente de teste usa parâmetros de 2027). Em produção, use **Conferir IBS/CBS** e fale com o contador.
- **Cancelamento:** a NF-e só pode ser cancelada até 24 horas depois da autorização. Para a NFS-e, o prazo depende das regras do município.
