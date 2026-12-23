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
2. **Empresa:** razão social, CNPJ, inscrição estadual e endereço. Em "Regime", escolha o regime da empresa (CRT).
   - **Nada fiscal vem preenchido sozinho:** regime (CRT), opção do IBS/CBS, município, CSOSN/CST, CFOP, natureza da operação, CST de PIS/COFINS e % total de tributos começam vazios. Sem o CRT o EmiteJá não presume Simples Nacional; sem a opção do IBS/CBS não presume Simples puro.
   - **Empresa cadastrada em versão antiga:** nada é apagado nem mudado ao abrir. Os campos que a versão antiga preenchia sozinha aparecem como "Valor antigo, a confirmar", com o botão **Está certo**. Confirme (ou corrija) e salve; fica gravado quem confirmou e quando. Certificado, notas, clientes e numeração continuam iguais.
   - **Falta algum campo?** O cadastro salva mesmo incompleto. O que falta só para a NF-e não para a NFS-e, e o contrário também. Consultar, baixar, imprimir, copiar e fazer backup não dependem disso.
   - **Regime:** uma regra só vale para a nota, a prévia, a conferência e a tela, sempre pela data da operação. A opção do Simples pelo híbrido ou pelo regime regular só tem efeito a partir de 01/2027 (LC 123/2006, art. 13, §§ 9º e 10; LC 214/2025, art. 348, III, c). Daí em diante, a NFS-e desses dois casos fica **bloqueada nos dois ambientes** até o governo publicar o esquema da Release 4, que traz o campo do regime.
   - **Excesso de sublimite:** informe o mês em que o ISS e o IBS saíram do DAS (LC 123/2006, art. 13-A). Sem ele a nota não sai. Em 2026 a nota vai com o ISS fora do DAS; a partir de 2027 o IBS também sai do DAS e vale o bloqueio acima.
   - **Atividade do Simples (cAtvSN):** o contador informa. Fica guardada e só vai na nota com a Release 4.
   - **Direito à redução do IBS/CBS:** se o cClassTrib tem redução e a empresa apura fora do DAS, a nota só sai com a **declaração do contador**: requisitos marcados um a um, nome completo do contador, CRC, início e fim. Cada cClassTrib tem a sua própria lista, tirada do artigo dele na LC 214/2025 (200052: art. 127, caput e § 1º, II, ou § 3º para educação física). A Configuração mostra as 66 classificações com redução da tabela oficial, as do NBS da empresa primeiro, cada uma com o que a lei exige e o link do artigo; 60 podem ser declaradas e 6 não têm o que declarar, com o motivo na tela (200055, 200056 e 410028 a 410031). Escolher uma redução ali não muda o cClassTrib da empresa. Requisito sobre o cliente, o produto ou a operação é confirmado de novo **em cada nota**, um a um, na hora de emitir (avulsa ou lote), e fica gravado na nota com quem confirmou e quando. **Validade:** a declaração vale no máximo **12 meses a partir da data em que é gravada** (regra do escritório, não da lei), com início e vencimento registrados. Vencida, não fundamenta nota nova, nem de competência antiga, e nada é renovado sozinho. Declaração antiga com prazo maior passa a valer só até 12 meses da gravação, e a que não tem um requisito exigido hoje precisa ser feita de novo. **Revogar declaração** encerra antes do prazo e não apaga o histórico; a nota que estava na fila com ela não sai. Fora desse período a nota não sai. CNAE, NBS e cClassTrib não provam o direito. O histórico (`declaracoes-beneficio.jsonl`, na pasta da empresa) só recebe linhas novas, cada uma amarrada à anterior por SHA-256. Se uma linha for mudada ou apagada por fora, a redução para de valer até nova declaração, e o arquivo alterado é guardado. A nota guarda uma cópia da declaração usada. No Simples puro e no MEI não é exigida, porque nenhuma redução é aplicada.
3. **NFS-e:** inscrição municipal, código de tributação nacional (6 dígitos, do item da LC 116) e alíquota de ISS do Simples. Confira os valores com o contador. Preencha também:
   - **Município (código IBGE)** da empresa. Obrigatório: sem ele a nota não sai. O nome da cidade e a UF vêm desse código.
   - **% total de tributos:** obrigatório (Lei 12.741). No Simples é um campo só; fora dele são três (federal, estadual e municipal). Se for zero, digite 0.
   - **Telefone e e-mail**: saem na nota (grupo do prestador) e aparecem no DANFSe.
   - **Código de tributação municipal** e **NBS**, se o contador indicar.
   - **IBS/CBS (reforma tributária)**: CST, cClassTrib e indicador da operação (cIndOp). A classificação é decisão do contador; o EmiteJá só confere com a tabela oficial. Regras na emissão (avulsa, cópia e lote), pelo cronograma oficial (Ato Conjunto RFB/CGIBS nº 4/2026, art. 1º, III e § 1º, com a redação do Ato Conjunto nº 7/2026), contado pela competência da nota:
     - **Vazio antes da data obrigatória:** a nota só sai se você confirmar que vai sem o grupo; a confirmação fica gravada na nota. Nota autorizada não quer dizer imposto em ordem.
     - **Vazio a partir da data obrigatória:** a emissão é bloqueada. Simples Nacional (e MEI): 01/01/2027; subitens 1.03, 1.05, 1.09, 16.01 e plataforma digital: 01/03/2027. Fora do Simples: serviços da lista da LC 116, 01/10/2026; 1.03, 1.05, 1.09, 16.01 e plataforma digital, 01/03/2027; fornecimentos fora da lista, 01/01/2027.
     - **Preenchido:** é conferido por inteiro e bloqueia se houver erro: CST e cClassTrib juntos, CST que combina com o cClassTrib, cClassTrib de uso em NFS-e, NBS obrigatório, que existe no Anexo B (senão o governo recusa, E0316) e que admite o cClassTrib, cIndOp válido, competência a partir de 01/2026.
     - **NBS x cClassTrib:** segue a correlação oficial da NFS-e, **Anexo VIII v1.02** (26/10/2026), pelo **par item do serviço e NBS**: o mesmo NBS pode ter classificações diferentes conforme o serviço (ex.: 113031000 é 000001 no 17.01 e 200052 no 17.14). Ex.: NBS 113022100 só admite 200052; com 000001 a nota não sai. Exceção: empresa que apura fora do DAS e não tem direito à redução pode **testar** o 000001 (tributação integral) no ambiente de teste, com confirmação, porque a Calculadora da RFB o aceita; em produção segue bloqueado até o teste confirmar. Para um NBS que existe no Anexo B mas não está no Anexo VIII, o EmiteJá usa a validação da Calculadora da RFB e mostra um aviso dizendo que a fonte é só a Calculadora. NBS fora do Anexo B (ex.: 104022900, 104032900, 109044000, que só existem na Calculadora) bloqueia a nota.
     - **NBS x serviço:** o NBS da nota precisa ser um dos que o **Anexo VIII v1.02** relaciona ao item do serviço (ex.: 17.19 admite 113022100, 113022200 e 113022300; 109058000, de serviços fiduciários, não). Quando o anexo tem o item e o NBS, mas os relaciona a outros, a nota **não sai**, no teste nem na produção, e o quadro da Configuração avisa. Se o item ou o NBS não está no anexo, só aparece um aviso. O EmiteJá não troca o NBS sozinho.
     - **Exceção de NBS:** se o contador responsável entende que o NBS é o certo, um administrador registra a exceção em Configuração, com justificativa escrita, nome completo, CRC e confirmação de que leu a divergência. Vale só para aquele serviço com aquele NBS. O alerta continua, cada nota pede confirmação própria, e a nota guarda a exceção inteira. Ela **não** libera NBS inexistente (E0316), classificação que o anexo não dá ao NBS, redução sem declaração nem 020202 na contabilidade. Se o governo recusar o NBS, a exceção é encerrada e não pode ser refeita com a mesma tabela oficial. Pode ser revogada a qualquer momento, e perde o efeito se a tabela oficial mudar.
     - **cClassTrib que exige tributação regular (550016 e 550022):** a nota não sai, nem com confirmação. O governo exige nesses casos o grupo gTribRegular (regras E0965/E1584 do Anexo I), que o EmiteJá ainda não monta.
     - **Código do serviço ausente ou inválido** (sem 6 dígitos ou fora da lista nacional de serviços do Anexo B oficial): o EmiteJá não decide a obrigatoriedade sozinho e a nota sem grupo não sai.
     - **Indicador da operação (cIndOp):** regras do Anexo I da DPS 1.02 (10/12/2026) e lista do Anexo VII. Se o cClassTrib tem tributação de IBS/CBS (ex.: 200052), o cIndOp é obrigatório e a nota sem ele não sai (o governo recusaria, E0860). Se o cClassTrib não tem tributação, o cIndOp não pode ir (E0859). Só quando a tabela não diz se o cClassTrib é tributado a nota sem cIndOp pede confirmação. Com ele, vale a lista do **Anexo VII v1.03 (NT 009)**, que é a que o Emissor Nacional usa: em 17/12/2026 a Produção Restrita recusou o cIndOp 030103 (que só está no Anexo I v1.02) com E0901, "código inexistente". As tabelas oficiais não batem entre si: o Anexo I v1.02 tem 32 códigos e marca 010101, 010102, 010103, 010106, 020202 e 020401 como "não vale" no período atual; o Anexo VII dá esses como válidos para NFS-e e traz 020102, que o Anexo I não tem; o Anexo C v1.01 tem só 26. O EmiteJá faz assim: código fora do Anexo VII (030103, 030104, 050103, 050104, 080101 ou inexistente) bloqueia (E0901); código do Anexo VII que o Anexo I diz que não vale bloqueia em produção e, no ambiente de teste, sai só com confirmação, para apurar o que o governo responde; código só do Anexo VII (020102) pede confirmação. O Anexo I tem uma coluna "à partir de DD/MM/AAAA" sem data publicada: o 050201, que lá vira "não vale", só gera aviso até a data sair. Se o cIndOp for diferente do INDOP que o Anexo VIII dá para o NBS, sai aviso (não bloqueia).
     - **Serviço sobre imóvel** (cIndOp 020101, 020201, 020202, 020301 e 020401): o governo exige o grupo de dados do imóvel (E0932), que o EmiteJá não monta, salvo nos serviços dispensados pelo Anexo I. Bloqueia em produção; no teste, pede confirmação.
     - **020202 na contabilidade:** a nota com NBS 113022100 (ou código de serviço 171901) e cIndOp 020202 não sai em nenhum ambiente, nem com confirmação. O certo é 100301 (Anexo VIII v1.02, item 17.19; LC 214/2025, art. 11, X). O EmiteJá não troca o código sozinho. Em serviço sobre imóvel o 020202 continua com as regras acima.
     - **Endereço do tomador:** quando o cIndOp usa o endereço do tomador (ex.: 100301), a nota só sai com CPF/CNPJ válido, cidade, CEP, logradouro, número e bairro do tomador (E0239).
     - **Classificação da própria nota** (substituição) manda sobre a da Configuração e nunca é completada com ela. Incompleta ou vazia com a Configuração preenchida: a nota não sai.
     - **De onde vem cada valor fiscal (precedência):**

       | Campo | Regra | Na cópia de nota |
       |---|---|---|
       | Código nacional, código municipal e NBS | Campo a campo: o da nota manda; campo vazio na nota usa o da Configuração | Vem da nota antiga só se "Códigos do serviço" for marcado; se for diferente da Configuração, aparece um aviso e a tela mostra os dois |
       | CST, cClassTrib e cIndOp | O grupo inteiro: com classificação na nota (substituição) vale só a da nota, nunca completada; sem ela, vale a da Configuração inteira | Nunca copiados; a nota nova usa a da Configuração atual (aviso se a antiga tinha outra) |

       Mudar a Configuração não muda nota já emitida nem o que já foi copiado para a tela. Cada nota emitida grava em `origemFiscal` o valor enviado de cada campo, de onde veio (nota, Configuração ou vazio) e o valor da Configuração quando era diferente. O registro segue a DPS autorizada: se um reenvio retirou um campo (ex.: código municipal depois do E0314), ele fica vazio, com o valor de antes e o motivo em `retirado`; o dhEmi gravado é o da DPS autorizada. Cada tentativa continua guardada com o seu XML.
     - **Confirmação:** vale só para aquela nota, com aqueles dados. Se a nota, a Configuração ou o ambiente mudar, ela para e pede de novo. No lote, cada NFS-e aparece com a sua situação e a sua caixa de confirmação; as não marcadas não saem e as outras seguem.
     - **Plataforma digital:** marque na Configuração se for o caso; muda a data.
     - **Tabelas oficiais usadas** (conferidas em 17/12/2026; o sha256 de cada arquivo fica gravado no próprio JSON):
       - Anexo B v1.01 da NFS-e Nacional (22/01/2026), lista de serviços (338 códigos) e NBS (918): `src/anexo-b.json`, gerado por `scripts/gerar-anexo-b.py`. sha256 `e74b0be8ad204e458932efb1716225a3fb5703a84e5475ce5c4c6789d1c61b1a`.
       - Anexo VIII v1.02 (26/10/2026), correlação item LC 116 x NBS x INDOP x cClassTrib (731 NBS, 208 itens): `src/anexo-viii.json`. sha256 `12cc80bc92687856b47e961b98cdbaa3f8cae568c099b3ef71994e73482ac7d0`.
       - Anexo I v1.02 (10/12/2026), aba de cIndOp (32 códigos): `src/cindop.json`. sha256 `8cfdca673129cba16ec570a6cc87a13251b367f14947f7e6c11e6f82ca068f6a`. Junto, para comparação: Anexo VII v1.03 NT 009 (sha256 `95f30a44ee94adeea57fb92f3a0337b1e62fdc106f393e73894087889be9e5aa`) e Anexo C v1.01 (sha256 `f59f066c5c3584ac26cc07d9b23f9fb6713e4bc9212b5e37fededf9244f29d15`). Os três JSON saem de `scripts/gerar-anexos-rtc.py` (passe os quatro xlsx baixados de gov.br/nfse).
       - Calculadora de Tributos da RFB, base **V0074 (26/11/2026)**, app 1.7.3: cClassTrib (CST, reduções, nomes, uso em NFS-e, se exige o grupo IBS/CBS e o gTribRegular), lida nos dados abertos por `scripts/atualizar-tabelas-rfb.mjs` e gravada em `src/lc214-dados.json` (versão em `tabelasRfb`). Reduções e nomes vêm daqui, não da IT. A Calculadora não diz qual versão da IT 2025.002 usa; **não está confirmado que a V0074 corresponde à IT v1.71** (o PDF da v1.71 não foi conferido).
       - Artigo da LC 214 e trecho grifado do PDF vêm de `scripts/gerar-lc214.mjs` (IT 2025.002 **v1.60**, pacote `@sinete/ibs-cbs-dados` 2026.9.3). As 9 classes novas da V0074 (000006, 200055, 200056, 400003, 400004, 550026 a 550029) e as 7 que mudaram de nome (200053, 410003, 410026, 410036, 550006, 550007, 820009) aparecem como **"artigo pendente de validação"** até o PDF da IT v1.71 ser conferido. Para atualizar: `gerar-lc214.mjs` e depois `atualizar-tabelas-rfb.mjs`.
       - Inferência registrada: "cIndOp obrigatório/proibido" usa o campo `exigeGrupoIbsCbs` da Calculadora como se fosse o `ind_gIBSCBS` do Anexo I; os dois não aparecem lado a lado em documento oficial.
     - A tela de emissão lista o que falta na Configuração, item por item, e diz o que só é aviso e o que impede a emissão.
4. **NF-e:** natureza da operação, CSOSN (ou CST do ICMS), CFOP e CST de PIS e COFINS. Todos obrigatórios e definidos com o contador.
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
4. **IBS/CBS:** o "Imposto previsto" e a **Prévia IBS/CBS**. A prévia é só informativa e **não vai na nota**: mostra base, redução do cClassTrib, alíquotas da competência e valores, e marca o que falta (**Falta**), o que é incerto (**Incerto**), o que depende do contador (**Contador**) e o que não combina com a tabela (**Divergente**). "Completa" só aparece quando tudo foi conferido. No **Simples com IBS/CBS dentro do DAS** (PGDAS), não há redução nem valor do regime regular: a prévia mostra "Dentro do DAS" (LC 214/2025, arts. 41, § 2º, e 348, III, c). No híbrido, só o IBS é calculado.
5. **Destinatário e local:** só conferência (destinatário = o próprio tomador; local da prestação; o município de incidência é o governo que define).

Competência futura (depois de hoje) dá para visualizar, com aviso, mas não para enviar: o governo recusa (E0015).

Clique em **Revisar e emitir** (na NFS-e ou na NF-e): aparece a **prévia da nota**, a folha como vai sair (DANFSe ou DANFE com a marca "PRÉVIA"), no ambiente de teste ou no oficial. Até aqui nada é enviado, gravado ou numerado. Número, chave e município de incidência ficam em branco porque o governo é que define; IBS/CBS e ISS retido são previsão. Na NFS-e, acima da folha aparece como fica o IBS/CBS: no Simples dentro do DAS, o aviso de que não há redução nem valor por fora (o que o governo eventualmente imprimir na nota é informativo); no regime regular, a **redução**: percentual, motivo, base legal (abre o PDF da LC 214 grifado) e quanto muda em reais. O percentual vem do cClassTrib e só entra com a declaração do contador válida na data.

Em cada NFS-e é preciso marcar **"Confirmo o serviço prestado"** (código do serviço, NBS, cClassTrib e cIndOp), no teste e na produção; fica gravado na nota quem confirmou. A emissão leva a marca da prévia: se qualquer dado da nota ou da Configuração mudou depois dela, o EmiteJá não envia e pede para revisar de novo. No lote, a confirmação é nota por nota. Só as correções já conhecidas depois de uma recusa do governo mudam a nota em relação à prévia (inscrição municipal recusada, código municipal recusado no teste, grupo PIS/COFINS), e o que foi retirado fica registrado.

Confira e clique no botão de emitir, embaixo da folha. Ele só libera com a prévia pronta e, em produção, com a caixa "Conferi os dados" marcada. Se a nota seria barrada, o motivo aparece e o botão fica travado. No **Lote do mês**, cada nota tem o botão **Visualizar a nota**.

### Copiar uma nota (cópia personalizada)

Em **Notas**, o botão **Copiar** abre "Escolher o que copiar": marque só os grupos que quer trazer (descrição, valor, informações complementares, retenção e alíquota do ISS, códigos do serviço, local, tomador). A competência é sempre a nova (obrigatória). A classificação IBS/CBS nunca é copiada: vem da Configuração. O tomador vem do cadastro atual; se algum campo do cadastro estiver vazio, ele fica vazio e aparece um aviso. A nota original e os XMLs dela não mudam. Uma nota que já foi copiada só sai de novo se você confirmar.

### Cadastro de clientes (tomadores) e da empresa

Cada campo guarda **de onde veio e quando** (digitado, consulta pública, nota autorizada, importação). Uma NFS-e autorizada só **preenche o que está vazio**; se o dado da nota for diferente do cadastro, vira uma **sugestão** para você aceitar ou recusar (aba **Clientes**, ou Configuração para a empresa). Nada é trocado sozinho, e uma nota mais antiga nunca passa por cima de um dado mais novo. Tomadores de uma empresa não aparecem na outra.

### Recusa E0314 (código municipal) e tentativas de envio

Cada tentativa de envio fica registrada na nota, com o XML enviado (`dps-tentativa-…-1.xml`, `-2.xml`…), sem regravar nada. O XML assinado é gravado **antes** de ser transmitido: se a pasta `dados` não aceitar a gravação, nada é enviado e o número continua livre. Se o governo responder e o resultado não puder ser gravado (disco cheio, rede caída), a tela diz isso, a nota fica pendente e **Consultar** resolve; não emita de novo. A DPS que o governo autorizou fica também em `dps-autorizada.xml`, igual byte a byte à transmitida. Nas notas de versões anteriores, o `dps.xml` pode ser o de uma tentativa recusada: o EmiteJá acha a DPS certa pela assinatura que está dentro da NFS-e, sem mexer nos arquivos.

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

Alíquotas usadas na prévia e na conferência: 2026, IBS 0,1% e CBS 0,9% (LC 214, arts. 343 e 346); **janeiro e fevereiro de 2027, transição**: a decisão do STF de 21/12/2026 (ADIs 8.053 e 8.071, acordo homologado, ainda sem referendo do Plenário) passou a cobrança da CBS e das novas alíquotas do IBS para 01/03/2027 e não há ato oficial dizendo qual alíquota vai na nota nesses dois meses, então o EmiteJá não calcula a prévia nem acusa diferença, só mostra um aviso (o preenchimento de CST, cClassTrib e cIndOp continua nas datas dos Atos Conjuntos 4/2026 e 7/2026); **de 03/2027 a 12/2027**, IBS 0,05% + 0,05% e CBS 10,4% (referência de 10,5% da Resolução do Senado nº 61/2026, menos 0,1 ponto pela LC 214, art. 347); **2028**, CBS estimada em 10,4% e marcada como provisória até a resolução do Senado para 2028.

Atenção: o ambiente de teste (Produção Restrita) tem calculado IBS/CBS com IBS 0,05% + 0,05% e CBS 11,2% (a estimativa antiga de 2027) mesmo em competência de 2026. Na produção, 2026 usa IBS 0,1% e CBS 0,9%. Essa diferença é do governo, não do EmiteJá; a conferência IBS/CBS marca como "ambiente".

Versões da nota: o EmiteJá usa a DPS 1.02 nos dois ambientes. Produção vai para o endereço novo `sefin.nfse.gov.br/v2` (o antigo `/SefinNacional` será desligado pelo governo); o teste vai para a Produção Restrita (`sefin.producaorestrita.nfse.gov.br`, que não tem /v2). A tela mostra o endereço e a versão antes de emitir. Se o governo recusar a versão ou o leiaute (E1235), o EmiteJá **não troca sozinho**: para e mostra o erro. Empresa do Simples no regime regular ou híbrido do IBS/CBS fica bloqueada em produção até a Release 4 (24/12/2026), porque o leiaute 1.02 de produção ainda não tem o campo. Os campos novos do Simples (`regApIBSCBSSN` e `cAtvSN`) já estão preparados, mas **desligados** (`RELEASE_4` em `src/nfse.js`): só entram na nota depois que o governo publicar o esquema oficial com eles. Cancelamento sem resposta confirmada fica como "cancelamento pendente": nada é reenviado; use "Consultar" na nota.

## Lote do mês (repetir as notas do mês passado)

Na aba **Lote do mês**, escolha o mês (vem marcado o mês passado) e clique em **Buscar notas do mês**. O EmiteJá traz as notas autorizadas daquele mês com cliente, serviço ou produtos e valores. Também dá para usar **Importar PDF ou XML…**: aceita o PDF do DANFSe (o da nota do Emissor Nacional) e XMLs de NFS-e ou NF-e, só da própria empresa. Com o certificado aberto, o EmiteJá usa a chave do PDF para baixar o XML oficial da nota; sem ele, lê o PDF e pede para você conferir.

Cada nota nova sai com a data de hoje e o próximo número. A **competência das novas NFS-e é obrigatória** e é exatamente a que você escolher em "Competência das novas NFS-e" (não é tirada da nota antiga). Se a opção estiver marcada, o mês escrito na descrição e nas observações é atualizado ("outubro/2026" vira "novembro/2026"). Em "Escolher o que copiar" você marca os grupos que vêm da nota antiga, como na cópia avulsa. Confira, mude o que precisar, desmarque o que não for emitir e clique em **Revisar e emitir**. As notas vão uma de cada vez. Uma nota que já foi repetida aparece desmarcada e só sai de novo se você marcar e confirmar, para não cobrar duas vezes.

## Base legal da reforma tributária (LC 214/2025)

A aba **Base legal (LC 214)** traz a Lei Complementar 214/2025 atualizada (com a LC 227/2026) dentro do EmiteJá, em PDF, e funciona sem internet. Pesquise por cClassTrib (ex.: 200052), por NBS (9 dígitos), por artigo ou por palavra (ex.: "contabilistas"). **Abrir no PDF** abre a lei já na página, com o trecho que fundamenta grifado em amarelo e sublinhado em vermelho, e um rótulo no rodapé dizendo qual é a redução.

Na validação de uma NFS-e (aba **Notas**, botão **Validar**), a conferência "IBS/CBS e base legal" diz se há redução, quanto e por quê, confere o CST e os percentuais com a tabela oficial, e avisa quando o NBS do serviço admite uma redução que a nota não usou. O botão **Ver base legal** abre o PDF no artigo.

Os artigos vêm da IT 2025.002 v1.60; os nomes e as reduções do cClassTrib vêm da Calculadora da Receita V0074 (veja a lista de tabelas acima). Para atualizar a lei ou a tabela, troque `assets/lc214/lc214.pdf` e rode `node scripts/gerar-lc214.mjs`.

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
- **Prévia IBS/CBS:** não calcula isenção, imunidade, suspensão, diferimento e outros tratamentos especiais, nem MEI; fora do Simples a base não desconta ISS e PIS/COFINS. A CBS de 2028 é provisória (estimada com a referência de 2027) e jan/fev de 2027 ficam sem cálculo (transição).
- **Código municipal, NBS e local da prestação** não são editáveis por nota na tela (vêm da Configuração ou da cópia).
- **NF-e:** a homologação na SEFAZ (SVAN) ainda não foi testada. O grupo IBS/CBS da NF-e não é montado: em produção a NF-e fica bloqueada para o regime normal (obrigatório desde 03/08/2026: Ato Conjunto RFB/CGIBS 4/2026, art. 1º, I), para híbrido, regular do Simples e excesso de sublimite a partir de 01/01/2027 (por segurança, porque o IBS sai do DAS) e para Simples puro e MEI a partir de 01/03/2027 (§ 1º, II, na redação do Ato Conjunto 7/2026). Antes disso a tela da NF-e avisa. O ambiente de teste continua disponível, com avisos.
- **Requisitos da redução:** o EmiteJá pede a confirmação de cada um, mas não tem como provar sozinho o tipo do cliente, a natureza do produto ou quem prestou o serviço.
- **Vigência por cClassTrib:** a RFB não publica a data de início e fim de cada código. O EmiteJá confere a lista atual, a competência e a validade da declaração.
- **Histórico das declarações de redução e das exceções de NBS:** qualquer linha mudada, tirada ou acrescentada por fora invalida o histórico (nenhuma declaração vale até uma nova, e o arquivo recusado fica guardado), mas não é cofre. Quem tem acesso à pasta `dados` e conhece o programa pode refazer o histórico inteiro. Para prova forte, guarde também a declaração assinada.
- **Simulador de preço:** mostra a redução do cClassTrib mesmo sem declaração (é só simulação, com aviso).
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
