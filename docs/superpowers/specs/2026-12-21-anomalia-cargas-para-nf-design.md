# Anomalia de Cargas também em Anomalias de notas fiscais

## Intenção
Quem registra uma anomalia numa entrega (Cargas/pedido: motivo + fotos/arquivos + PDF de resumo) não deve ter de cadastrá-la de novo em Anomalias de notas fiscais. O sistema passa a criar lá a anomalia da NF, com os arquivos à vista.

## Pedido do usuário (palavras dele)
"caso alguém crie uma anomalia na parte de cargas puxe também para a parte de anomalias de notas fiscais os arquivos tudo". Decidido por ele: **todos** os motivos viram anomalia de NF (opção B), inclusive os sem tipo equivalente.

## Metas
- Ao clicar em "Salvar anomalia" numa entrega (`POST /api/orders/:id/deliveries/:seq/anomalia/salvar`), cada NF de venda da entrega ganha uma anomalia de NF.
- A ficha da anomalia de NF mostra os arquivos da entrega (fotos, arquivos e o PDF de resumo).
- Salvar de novo não duplica.

## Fora do escopo
- Marcar só o motivo (sem salvar) não cria nada.
- Mudar ou remover o motivo depois não apaga nem altera a anomalia de NF (cancela-se à mão, como hoje).
- Ligar a etapa (CE/RA/AP) a e-mails: já existe e não muda.
- Anexar arquivos direto na anomalia de NF (só os da entrega aparecem).

## Decisões
- **Quando:** só em "Salvar anomalia", porque aí os arquivos já estão anexados.
- **Motivo → tipo** (tabela no servidor): falta_peso→quebra_peso; falta_pecas, falta_peso_peca, falta_caixa, troca_palete→troca_falta_peca; sobra_peso→sobra_peso; qualidade, sem_vacuo, produto_invertido, camera_fria→qualidade; **todos os demais→`outro`** (novo tipo "Outros"; sem prazo próprio além dos padrões das etapas).
  *(Minha escolha: falta_peso_peca→troca_falta_peca e camera_fria/sem_vacuo/produto_invertido→qualidade; troque se preferir.)*
- **NFs da entrega:** as notas de venda do faturamento do pedido (`billing.invoices`) ou, sem faturamento, as do Drive (`notasDrive`); devolução e revenda ficam de fora. Uma anomalia por NF; com mais de uma NF, as observações dizem "Entrega com N notas: cancele a que não se aplica". Sem nenhuma NF de venda não cria e o resultado diz o motivo (a ficha da entrega continua funcionando).
- **Arquivos por ligação, sem cópia:** a anomalia guarda `pedido_id` e `entrega_seq`; a ficha lista os anexos da entrega no momento e abre pelo `/api/attachments/:id` que já existe (mesmo acesso: logística, vendas, administração, TI). Anexo novo depois aparece sozinho.
- **Sem duplicar:** anomalia da mesma NF e mesmo tipo ainda aberta é reaproveitada (só passa a ter a ligação com a entrega, se não tinha). Cancelada/encerrada não é recriada nem mexida (mesma regra do e-mail).
- **Dados preenchidos:** NF e cliente do Drive (como `criarAnomalia`), placa/planta da nota, observação "Criada da entrega do pedido X (motivo)", mais a observação da entrega se houver.
- **Aviso:** o sino já avisa "Anomalia criada: NF …" (`avisoDaAnomalia`); usa o mesmo aviso.

## Abordagens consideradas
1. **Ligar por referência (escolhida):** colunas `pedido_id`/`entrega_seq` na anomalia; arquivos lidos da entrega. Pequena, não duplica arquivos, acompanha anexos novos.
2. Copiar os arquivos para a anomalia: arquivos duplicados no S:, e o que for apagado numa ponta continua na outra.
3. Só um link "ver no pedido": não atende "os arquivos tudo" na ficha.

## Fica para quem constrói
Nome exato das colunas/rotas, a ordem dos arquivos na ficha, e o texto curto do botão "Abrir pedido" (se couber sem texto explicativo, preferência do projeto).
