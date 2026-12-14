# Caixaria: não gerar pedido repetido

## Intenção
A caixaria passa a ser gerada só no site. O site não conhece os pedidos feitos no Emissor Local
e, por isso, os mostra como não feitos e pode sugerir um número já usado.

É a primeira de quatro mudanças na Caixaria. Depois vêm: informações da instrução nas Cargas,
e-mail pedindo as instruções fechadas e tela mais clara.

## Objetivos
- O histórico do Emissor Local entra no site uma vez, sem perder nem sobrescrever nada.
- Um pedido já feito aparece como feito, com o número.
- Gerar de novo exige confirmação explícita.
- A próxima numeração considera os pedidos importados.

## Fora do escopo
- Sincronizar com o Emissor Local de forma contínua.
- Escrever direto no banco de produção.
- Mudar as Cargas, o e-mail ou o visual.

## Abordagens consideradas
| Abordagem | Custo | Situação |
|---|---|---|
| Botão de importação no site (administrador envia `hajan_pedidos.db`) | Uma tela pequena e uma rota | **Escolhida**: quem importa vê o que entra, e nada é feito por fora |
| Script que grava direto no banco da nuvem | Menos código | Descartada: mexe na produção sem conferência |
| Sincronização contínua pela máquina do escritório | Mais partes para manter | Descartada: o Emissor Local deixa de ser usado |

## Decisões
1. **Importação** (só administrador): envia o arquivo, vê um resumo do que vai entrar e confirma.
   Entram o histórico semanal, os pedidos para clonagem e a lista de instruções.
   O que já existe no site fica como está. Importar duas vezes não duplica nada.
2. **Regra do pedido já feito:** fica a que o site já usa.
   - Mesmo nº de pedido JBS **ou** mesma Inst. Filial: feito.
   - Mesma unidade e datas, sem essa ligação: "possível".
   - A regra do Emissor Local ("a Inst. Filial decide") foi testada sobre o backup e descartada:
     desfaria 10 das 45 ligações atuais e avisaria menos, não mais.
3. **Cargas:** Inst. Filial já anotada numa carga também conta como pedido feito.
4. **Confirmação:** com pedido já feito, carregar para gerar outro pede "gerar mesmo assim".
5. **Mudança:** PDF novo com outra placa, transportadora ou local de carregamento avisa qual
   pedido atualizar.

## A cargo de quem implementa
Textos da tela, formato do resumo e nomes das funções.

## Cuidados
- O arquivo enviado não é confiável: é aberto só para leitura, com limite de tamanho, e apagado
  depois.
- Repositório público: testes só com nomes e números inventados.
