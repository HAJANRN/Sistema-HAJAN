# Importar as CEs do AppSheet (entrega 1 de 5)

## Para quê
A equipe vai deixar o app "Hajan - Anomalias" (AppSheet) e usar só a aba Anomalias do HAJAN, digitando o mínimo. Sem o histórico e as pendências aqui, seria preciso manter os dois, e a numeração das CEs poderia se repetir.

Ordem das entregas: **1. importação** · 2. rascunho no Gmail com anexos · 3. parcelas com aviso de vencimento · 4. revenda · 5. veículo, entregas e ordem pelo pedido.

## O que existe lá
Perto de 500 linhas no controle (CEs 727/26 a 1134/26). Numa leitura parcial de 404: 332 "CE criada", 62 "AP recebida", 9 "RAAC recebida", 1 "CE Enviada". Há também registros "Pendente N", sem número de CE.

**Corte:** entram só as CEs criadas de **15/11/2026 em diante** (data de criação da CE). As anteriores ficam no AppSheet, inclusive pendências antigas de RAAC e AP.

## Caminhos considerados
- **A. Planilha do AppSheet em Excel:** completa e rápida de repetir. A planilha não está disponível agora.
- **B. Ler pelas telas do AppSheet (escolhido):** não depende da planilha; é lento e exige conferência.
- **C. Só o que está em aberto:** menor, mas o histórico ficaria no AppSheet.

Se a planilha aparecer, ela substitui a leitura de telas; o resto do desenho não muda.

## Como funciona
1. **Leitura (Claude, só leitura):** telas "Criação de CE" e "Controle de anomalias" e o detalhe de cada CE (produtos). Nada é criado, editado nem enviado no AppSheet. O resultado é um arquivo JSON numa pasta do computador, fora do repositório (tem dados de clientes).
2. **Importação (no HAJAN):** em Anomalias, Administração/TI escolhem o arquivo. A tela mostra quantas serão criadas, completadas e ignoradas (com o motivo) e só grava depois da confirmação.

## Regras
- A chave é o número da CE. Sem número ("Pendente N"), a chave é o identificador da linha no AppSheet. Importar de novo não duplica.
- CE que já existe no HAJAN: só completa campos vazios; o que a equipe digitou manda; a etapa nunca volta.
- Etapa: AP recebida → AP recebida; RAAC recebida → RA recebida; CE enviada → CE enviada; "CE criada" → CE enviada se o e-mail consta como "Enviado", senão Aviso. As datas de cada etapa vêm do AppSheet.
- Produtos vão para a tabela de produtos (faturado, faltante, preço).
- Parcelas e revenda ainda não têm campos: entram em Observações e são movidas nas entregas 3 e 4.
- A próxima CE sugerida continua a partir da maior importada.
- A importação não gera notificações.
- Antes de gravar em produção, é feita uma cópia do banco.

## Fora desta entrega
Fotos e anexos, "Controle de anomalias (Antigo)" e "Criação de CE (Antigo)", e as entregas 2 a 5.

## Como conferir
Testes das regras acima; importação num banco de teste; comparação de totais (quantidade por etapa) e de 10 CEs sorteadas, campo a campo, com o AppSheet.

## Fica a critério de quem implementa
Formato do JSON, divisão dos módulos e o desenho da tela de prévia.
