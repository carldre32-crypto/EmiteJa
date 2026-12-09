# XSDs usados nos testes (não são usados pelo programa)

Cópias públicas dos pacotes de esquema da DPS do Sistema Nacional NFS-e, baixadas em 09/12/2026
(o portal gov.br não abre a partir do ambiente de desenvolvimento). Servem só para os testes conferirem
o XML que o EmiteJá monta. **Não comprovam a compatibilidade com a produção**: isso exige o pacote
oficial do ambiente de produção, conferido pelo escritório.

| Pasta | Versão | Origem |
| --- | --- | --- |
| `1.02-acbr` | 1.02 (NT 009, Produção Restrita) | github.com/joaoduarte19/ACBr, `Schemas/NFSe/PadraoNacional/1.02/Homologacao` |
| `1.01-20261020` | 1.01 de 20/10/2026 (`indDest` dentro de `IBSCBS`) | github.com/nfse-nacional/nfse-php, `references/schemas/20261020` |
| `1.01-20261124` | 1.01 de 24/11/2026 (`indDest` em `infDPS`) | github.com/nfse-nacional/nfse-php, `references/schemas/20261124` |

Existe ainda um esquema 1.01 anterior à NT 009 (sem `finNFSe` em `infDPS`). A DPS do EmiteJá não passa nele.
