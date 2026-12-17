# Clientes que trocam de carro na caixaria — design

Data: 2026-12-17. Escopo: só caixaria (CXS; CHQ e SPG entram junto porque usam o mesmo lote).

## Intenção

A JBS refaz as instruções até o faturamento: um cliente (pedido JBS) pode sair de um carro e ir para outro,
ou ser trocado por outro cliente no mesmo carro (caso do pedido 3877: Oeste Frios virou D Rodrigues).
Hoje o sistema só **avisa** ("entregas que faltam: pedido JBS X, já está no pedido nº Y") e o pedido
JBS já usado em outro pedido em andamento não entra no carro novo. Quem resolve é a pessoa, na mão, e
sobram PDF errado, cliente em dois carros ou em nenhum.

Pedido do usuário: o sistema faz a troca **sozinho e avisa**. A carteira/instrução mostra o estado
provisório; o **faturamento** é a certeza (relatório de faturamento e notas fiscais no Drive).

## Objetivos

1. Quando a carteira ou uma instrução nova põe um pedido JBS em outra Inst. Filial, o pedido sai do pedido
   HAJAN antigo e entra no certo (que é gerado, se ainda não existe). Cargas, clones e PDFs dos dois
   pedidos são atualizados.
2. O que o faturamento confirmar vale mais que a carteira e **trava** o cliente naquele carro.
3. Cada troca gera um aviso com antes e depois (notificação da equipe logística, rota `anomalias`) e uma
   linha no histórico dos dois pedidos.

## Fora do escopo / anti-objetivos

- PÇS, e entregas sem `pedido_jbs` (feitas à mão): não se movem sozinhas.
- Não apagar pedido HAJAN que ficou sem entregas: só avisar.
- Não mexer em cliente confirmado no faturamento, nem desfazer correção manual feita depois da última
  mudança da JBS.
- Cliente que **some** de uma instrução sem aparecer em outra (cancelamento ou PDF incompleto): só aviso.

## Como funciona

**Estado provisório (carteira e instruções).** A cada carteira ou instrução que entra (mesmo ponto onde
#178 já atualiza carro e embarque), para cada pedido HAJAN de caixaria em andamento e cada entrega com
`pedido_jbs` não confirmada:
- se o pedido JBS aparece na carteira numa Inst. Filial diferente da da entrega, é uma troca;
- destino = pedido HAJAN em andamento da mesma unidade cuja Inst. Filial é a nova; se não existe, a
  entrega sai do pedido antigo e o lote automático gera o carro novo na mesma rodada;
- origem e destino são atualizados com o mesmo caminho do botão "Atualizar o pedido"
  (`atualizarPedidoComMontado`: clone, Cargas, PDF), e o mesmo cuidado de #178: só age quando o conteúdo da
  carteira para aquele pedido JBS mudou desde a última vez que foi visto (tabela de "visto"), para não
  desfazer correção manual.

**Estado confirmado (faturamento).** Três fontes, da mais forte para a mais fraca:
1. relatório de faturamento (já lido em `conferenciaFaturamento.js`): pedido JBS → Inst. Filial faturada;
2. notas fiscais do Drive (`notas_drive`: `inst_filial` + CNPJ do destinatário, e o pedido JBS quando a
   nota o traz);
3. carteira/instrução (provisório).
Uma nova tabela `entregas_confirmadas` (pedido_jbs, inst_filial, fonte, quando) guarda o que foi confirmado.
Se a confirmação mostra o cliente num carro diferente do do sistema, a troca é feita na hora e fica
travada; instruções posteriores não movem mais esse pedido JBS (só avisam).

**Aviso.** `Pedido JBS 68645472 (OESTE FRIOS) saiu do pedido 3877 e foi para o 3881 — pela carteira de
17/12` (ou `— confirmado no faturamento`/`na nota 12345`), com os dois PDFs regerados. Se a troca não pôde
ser feita (pedido encerrado, pedido sem entregas), o aviso diz o motivo e nada é alterado.

## Abordagens consideradas

- A) só carteira/instrução: erra enquanto a carteira é provisória e não tem o travamento.
- B) só faturamento: o erro só aparece depois de faturado.
- **C) A + B (escolhida pelo usuário), com as notas do Drive como segunda fonte de confirmação.**

## Escolhas minhas (marcadas para conferência)

- Pedido HAJAN que fica sem entregas não é apagado.
- O aviso reusa a notificação `anomalias` da logística já usada pela conferência do faturamento.
- Troca de cliente *dentro do mesmo carro* (3877) entra no mesmo mecanismo: o pedido JBS que sai e o que
  entra são duas trocas na mesma Inst. Filial; só se faz quando o novo está na carteira e o antigo foi para
  outra Inst. Filial; se o antigo simplesmente sumiu, é só aviso.
- Como o PDF já foi enviado à JBS, a troca regera o PDF e o aviso diz isso; o usuário aceitou.

## Para o construtor decidir

- Se a nota fiscal do Drive traz o número do pedido JBS (campo `casamento`?) ou só Inst. Filial + CNPJ; sem o
  número, a confirmação por nota usa Inst. Filial + CNPJ do cliente da entrega.
- Onde guardar o "visto" por pedido JBS (estender `pedidos_instrucao_vista` ou tabela nova).
- Testes: troca entre dois pedidos existentes; troca para pedido que ainda não existe; cliente confirmado
  não se move; cliente que some só avisa; correção manual não é desfeita; idempotência (rodar duas vezes).
