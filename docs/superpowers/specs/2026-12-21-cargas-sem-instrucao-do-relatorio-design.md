# Cards de "Notas sem pedido" também a partir do relatório de faturamento

## Intenção
Hoje o painel "Notas sem pedido" (Cargas, só Administração e TI) só lista a carga de caixaria cuja Inst. Filial está na carteira da JBS (`emissor_instrucoes_jbs`, preenchida pelo Emissor). Pedidos faturados que não passaram pelo Emissor ficam sem card. Em 21/12, 22 instruções filial do relatório de faturamento (fora devolução com revenda) estavam nessa situação; 8 delas são as que a equipe quer cobrar da JBS (931252, 364876, 198486, 323801, 323800, 658868, 59582, 217470).

## Metas
- O relatório de faturamento (Código Instrução, Código Instrução Filial, Empresa de Entrega = unidade, cliente, cidade, pedido, Número Documento, peso, valor, data) alimenta uma tabela própria; o painel lista essas cargas **marcadas "sem instrução fechada"**, com o botão "Pedir instrução" que já existe.
- Nascem inclusive as cargas cuja NF ainda não está nas notas do Drive (peso/valor/NF vêm do relatório).
- Atualização sem trabalho manual: a carga some do painel sozinha quando a instrução passa a ser de um pedido (mesma regra de hoje) e, se a carteira da JBS ganhar a instrução, a linha da carteira vale no lugar da do relatório.
- Cortar por **cliente** (persistido) o que a equipe não quer cobrar, sem card e sem aviso.

## Fora do escopo
Criar pedidos (orders) de verdade; mexer em `emissor_instrucoes_jbs`; devolução com revenda (nome da instrução com "DEVOLU") nunca vira card; pedido de HAJAN para essas cargas.

## Decisões
- **Tabelas próprias** `instrucoes_do_relatorio(inst_filial PK, instrucao, unidade, cliente, cidade, pedidos TEXT json, nfs TEXT json, kg, valor, faturado_em, visto_em, avisada_em)` e `clientes_ignorados(nome PK normalizado, em)`; não toca na carteira da JBS (o Emissor e `cartoesParecidos` seguem lendo só dela).
- **Quando grava:** a cada importação do faturamento (`syncBilling`), upsert por Inst. Filial das linhas com Inst. Filial e sem "DEVOLU" no nome; fica como estava se a linha some do relatório (só esquece depois de 60 dias sem aparecer).
- **Quando vira card:** a Inst. Filial não é instrução de pedido, a NF não é de pedido faturado (mesma regra de `notasSemPedido`), não está na carteira, não está ignorada e a data de faturamento é de 01/12/2026 em diante (`INICIO_DO_PAINEL`). Com NF no Drive, usa as notas do Drive; sem NF no Drive, notas sintéticas do relatório (`numero`, `peso`, `valor`, marcadas `doRelatorio`).
- **Instrução do card:** o Código Instrução do relatório; se a Inst. Filial tem vários códigos, o mais recente. O e-mail "Pedir instrução" usa instrução + unidade + Inst. Filial como já faz.
- **Aviso do sino (pedido do usuário em 21/12):** a cada relatório de faturamento lido, se aparecer Inst. Filial nova sem carga (mesmas regras de "vira card", fora clientes ignorados), cria **uma notificação** para Administração e TI com cliente, pedido, NF, peso e valor de cada uma, rota Cargas. Cada Inst. Filial avisa uma só vez (`avisada_em`); reler o mesmo arquivo não repete. Na primeira leitura depois de entrar no ar avisa as 8 de uma vez, num aviso só.
- **Ignorados são por cliente, não por instrução (pedido do usuário):** `clientes_ignorados` semeada com KAENNE ALIMENTOS e ARAUJOFRIOS (os que ele cortou em 21/12); instruções novas desses clientes não viram card nem aviso. O card tem "Ignorar cliente" (Administração/TI) para cortar outros; dá para reativar.
- **Tela:** selo "sem instrução fechada" na linha da carga e botão "Ignorar cliente"; sem texto explicativo longo.

## Abordagens
1. **Alimentar `emissor_instrucoes_jbs` com o relatório (descartada):** simples, mas mistura dado do relatório com o da JBS, só cobre cargas com NF no Drive e pode afetar o Emissor.
2. **Tabela própria (escolhida pelo usuário, opção B):** isola o dado, cobre as 8 inclusive sem NF no Drive e se repete a cada relatório.
3. Criar orders de verdade: inventaria número HAJAN e fluxo de instrução; fora do pedido.

## Fica para quem constrói
Nomes de rotas, onde fica o parse do relatório (reaproveitar o leitor de `billing.js`), ordem das cargas no painel.
