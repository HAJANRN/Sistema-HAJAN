# Inst. Filial em dois cartões e emissão da mesma carga em dobro (design curto)

## Problema (medido no backup de 21/12 08:30)
- **3871 (NVR, embarque 11/12) e 3876 (NVR, embarque 14/12) são a mesma carga**, emitida duas vezes. O 3871
  veio da planilha e não guarda pedido JBS. Em 14/12 10:28 ele recebeu a Inst. Filial 556384, que não existe
  em nenhuma instrução salva. Às 18:44 o 3876 foi emitido no site; o sistema só reconhece "já feito" por
  instrução ou pedido JBS, então o 3871 contou como pendente.
- Em 18/12 11:41 o 3871 recebeu à mão a Inst. Filial **984917**, que é do CGR e já estava no cartão 3873 (CGR).
  Dois cartões de unidades diferentes ficaram com a mesma instrução. A edição manual não confere nada
  (`updateOrderFields`, `server/store.js:1753`), e a instrução aparece como "984.917" e "984917".
- Comparar clientes entre cartões não serve: 17 pares nos 81 cartões CXS, quase todos normais, e o par
  3871 × 3876 nem entra na regra mais forte.

## Objetivo
- **A.** Quem digita uma Inst. Filial que já está em outro cartão recebe um aviso e confirma antes de salvar.
- **B.** Quem emite um pedido de caixaria recebe um aviso quando há, na mesma unidade e em até 7 dias de
  embarque, um cartão ainda sem instrução ligada ("pode ser a mesma carga").

## Fora do escopo
- Excluir ou juntar o 3871 (o usuário faz pelo Histórico).
- Conferir se a instrução digitada pertence a outra unidade quando não há cartão com ela.
- Heurística por clientes; o histórico de mudanças de cliente/ordem/carro.

## Abordagens
- **A no servidor (descartada):** a edição é "offline primeiro" (a tela grava local e sincroniza depois); uma
  recusa do servidor chegaria depois de o valor errado já estar na tela.
- **A na tela (escolhida):** confere nos pedidos já carregados no aparelho, antes de salvar.
- **B por clientes (descartada):** ruído e não pega o caso real.
- **B por "cartão sem instrução ligada" (escolhida):** na emissão, no servidor.

## Design
**A — `src/screens/OrderDetail.tsx` (campo Inst. Filial) e `src/screens/SemInstrucao.tsx` (botão Confirmar)**
- Função `outrosComAInstrucao(pedidos, atual, texto)` em `src/instrucaoRepetida.ts`: compara só os dígitos
  (ignora pontos, espaços e zeros à esquerda não importam; mínimo 4 dígitos) com `branchInstruction` dos
  outros pedidos locais; devolve `[{ number, route, shipDate }]`.
- Antes de `patchOrderFields(order, { branchInstruction })`: se há resultado, `window.confirm("A Inst. Filial
  984.917 já está no pedido 3873 (CGR, embarque 11/12). Salvar mesmo assim?")`. Não: o campo volta ao valor
  salvo e nada é gravado.

**B — `POST /api/emissor/pedidos`** (`server/emissorPedidos.js`), novo módulo `server/cartoesParecidos.js`
- `cartoesParecidos(db, { sigla, embarque, numero })` devolve os cartões CXS (`orders`) com `route = sigla`,
  embarque a até 7 dias, `number` diferente de `numero`, e **sem instrução ligada**: Inst. Filial vazia; ou
  que não está em `emissor_instrucoes_jbs` nem em `notas_drive`; ou que, em `emissor_instrucoes_jbs`, é de
  outra unidade. Compara só dígitos. Tabela ausente conta como "não conhecida".
- Só para pedido que inclui CXS. Pula com `substituir` ou `emitirMesmoAssim`. O lote nunca passa.
- 409 `{ error: 'há pedido(s) da mesma unidade sem instrução ligada: 3871 (NVR, embarque 11/12, instrução
  "984917"). Pode ser a mesma carga', parecidos: true, cartoes: [...] }`.
- `GerarPedido.tsx`: no 409 com esse começo de mensagem, confirma "Emitir mesmo assim?" e reenvia com
  `emitirMesmoAssim: true` (mesmo campo da checagem de instrução repetida).

## Decisões minhas (pode trocar)
- Janela de 7 dias e só cartões CXS.
- O lote também é bloqueado nesse aviso (medido: 1 aviso em 12 pedidos desde 01/12, o do 3876).
- A usa os pedidos carregados no aparelho; um pedido que ainda não foi baixado não entra na conferência.

## Testes
- `outrosComAInstrucao`: "984.917" bate com "984917"; o próprio pedido não conta; menos de 4 dígitos não conta.
- `cartoesParecidos`: acha o 3871 para um NVR de 14/12; não acha cartão de outra unidade, fora dos 7 dias,
  nem cartão com instrução conhecida da própria unidade; instrução conhecida de outra unidade conta.
- Rota: 409 `parecidos` sem confirmação; 200 com `emitirMesmoAssim`; 200 com `substituir`; o lote bloqueia.
