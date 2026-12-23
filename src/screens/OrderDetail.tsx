import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent, createContext, useContext } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronDown, Container, FileDown } from 'lucide-react';
import { api, attachmentUrl } from '../api';
import { AcoesDoPedido } from './AcoesDoPedido';
import { SeloCorrigido } from './SeloCorrigido';
import { db } from '../db';
import { instrucoesRepetidas, outrosComAInstrucao, perguntaInstrucaoRepetida } from '../instrucaoRepetida';
import { linkDanfe, usePdfsDrive } from './NotasDrive';
import { OrderHistory } from './OrderHistory';
import { BotaoDadosFaturamento } from './EmailDadosFaturamento';
import { LinhaDoTempoProrrogacao } from './LinhaDoTempoProrrogacao';
import { atualizarSelos, SeloProrrogacao } from './SeloProrrogacao';
import {
  deleteAnomalyFile,
  patchDeliveries,
  patchDelivery,
  patchOrderFields,
  queueAttachmentFile,
  removeQueuedFile,
  saveAnomalyToFolder,
  setAllDeliveries,
  subscribeSync,
  syncSnapshot,
  syncNow,
} from '../sync';
import {
  alvosDoStatus,
  clientesDaCarga,
  notasPorProduto,
  statusAoDesfazer,
  statusAtivo,
  statusDoCliente,
} from '../cargas/porCliente';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_STATUS_LABEL,
  FINAL_STATUSES,
  REASON_GROUPS,
  REASON_LABEL,
  REFUSAL_REASONS,
  STATUS_ACTIONS,
  STATUS_LABEL,
  TYPE_CLASS,
  TYPE_LABEL,
  TYPE_SOURCE,
  invoiceKindOf,
  invoicesForDelivery,
  isPhoto,
  isEscDelivery,
  isSchedulable,
  type Attachment,
  type Delivery,
  type DeliveryPatch,
  type BillingInvoice,
  type DeliveryProduct,
  type DeliveryStatus,
  type Order,
  type OrderPatch,
  type RefusalReason,
} from '../types';
import { exigeAgendamento } from '../cargas/agendamento';
import { fmtEta, fmtFullDate, fmtKg, fmtMoney, todayISO } from '../utils';

function AvisoInstrucao({ order }: { order: Order }) {
  const outros = useLiveQuery(async () => instrucoesRepetidas(await db.orders.toArray()).get(order.id), [order.id, order.branchInstruction]);
  if (!outros) return null;
  return <span className="recusa-flag">instrução também no {outros.map((o) => o.number).join(', ')}</span>;
}

interface Props {
  orderId: string;
  onBack: () => void;
  /** Abre o pedido PÇS na montagem de carga (carreta parada por parada). */
  onVerCarreta?: (orderId: string) => void;
  /** Abre a ficha da anomalia já na parte da CE, sem sair do pedido. */
  onAbrirCe: (anomaliaId: number) => void;
  /** Muda quando a ficha da CE é fechada, para o card conferir as anomalias de novo. */
  versaoCe: number;
}

const AbrirCe = createContext<{ abrir: (anomaliaId: number) => void; versao: number }>({ abrir: () => {}, versao: 0 });

export function OrderDetail({ orderId, onBack, onVerCarreta, onAbrirCe, versaoCe }: Props) {
  const order = useLiveQuery(() => db.orders.get(orderId), [orderId]);
  const [versaoProrrogacoes, setVersaoProrrogacoes] = useState(0);
  const atualizarProrrogacoes = () => {
    setVersaoProrrogacoes((v) => v + 1);
    void atualizarSelos();
  };

  if (!order) {
    return (
      <section className="empty">
        <h3>Pedido não encontrado</h3>
        <p>Ele pode ter sido substituído por uma revisão mais nova da planilha.</p>
        <button type="button" className="btn" onClick={onBack}>
          Voltar
        </button>
      </section>
    );
  }

  const controlaveis = order.deliveries.filter((d) => !isEscDelivery(order, d.name));
  const semControle = order.deliveries.length - controlaveis.length;
  const total = controlaveis.length;
  const finalizadas = controlaveis.filter((d) => FINAL_STATUSES.includes(d.status)).length;
  const percent = total ? Math.round((finalizadas / total) * 100) : 0;
  const isCaixaria = order.type === 'CXS';
  /** O pedido com o número antigo some deste navegador e a lista é lida de novo. */
  const sairDaLista = async (id: string) => {
    onBack();
    await db.orders.delete(id);
    await syncNow();
  };

  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ‹ Voltar ao painel
      </button>

      <section className="panel detail-head">
        <div className="detail-title">
          <span className={`type-pill ${TYPE_CLASS[order.type]}`}>
            {TYPE_SOURCE[order.type]}
          </span>
          <h2>
            Pedido {order.number} <span className="rev">{order.revision}</span>
          </h2>
          <span className="route-pill">{order.route}</span>
          <SeloProrrogacao order={order} />
          <AvisoInstrucao order={order} />
          {order.pendingSync && <span className="sync-dot" title="Alterações aguardando envio" />}
          {order.type === 'PCS' && onVerCarreta && (
            <button type="button" className="btn ghost small" onClick={() => onVerCarreta(order.id)}>
              <Container size={14} aria-hidden="true" /> Ver carreta
            </button>
          )}
          <img className="detail-logo" src="/images/hajan-mark.png" alt="HAJAN" />
        </div>
        <p className="panel-sub">
          {TYPE_LABEL[order.type]} · entrega {fmtFullDate(order.deliveryDate)} · embarque{' '}
          {fmtFullDate(order.shipDate)}
        </p>

        <SeloCorrigido numero={String(order.number)} categoria={order.type} />

        <AcoesDoPedido
          numero={String(order.number)}
          onRenumerar={async (novo) => {
            await api.renumerarCarga(order.id, novo);
            await sairDaLista(order.id);
            return [];
          }}
          onExcluir={async () => {
            await api.excluirCarga(order.id);
            await sairDaLista(order.id);
            return [];
          }}
        />

        <OrderFields order={order} />
        {order.type === 'PCS' && <BotaoDadosFaturamento order={order} />}
        {(order.type === 'CHQ' || order.type === 'SPG' || order.type === 'CXS') && (
          <LinhaDoTempoProrrogacao order={order} versao={versaoProrrogacoes} aoMudar={atualizarProrrogacoes} />
        )}
        <OrderHistory order={order} />

        <div className="detail-progress">
          <div className="progress" aria-hidden="true">
            <div className="progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="progress-caption">
            <span>
              {percent}% concluído
              {semControle > 0 && (
                <em
                  className="esc-note"
                  title="Clientes ESC aparecem na lista e podem ser marcados como Em rota, No cliente ou Entregue, mas ficam fora do percentual."
                >
                  {semControle} ESC fora da conta
                </em>
              )}
            </span>
            <span>
              <button
                type="button"
                className="link-btn"
                onClick={() => void setAllDeliveries(order, 'entregue')}
              >
                Marcar todas entregues
              </button>
              <span className="dot-sep" aria-hidden="true">
                •
              </span>
              <button
                type="button"
                className="link-btn"
                onClick={() => void setAllDeliveries(order, 'recusado')}
                title="Marca todas as entregas como recusado (carga recusada)"
              >
                Recusar toda a carga
              </button>
              <span className="dot-sep" aria-hidden="true">
                •
              </span>
              <button
                type="button"
                className="link-btn"
                onClick={() => void setAllDeliveries(order, 'pendente')}
              >
                Reabrir
              </button>
            </span>
          </div>
        </div>
      </section>

      <ol className="delivery-list">
        {clientesDaCarga(order.deliveries).map((linhas, i) => (
          <AbrirCe.Provider key={linhas[0].seq} value={{ abrir: onAbrirCe, versao: versaoCe }}>
            <ClienteRow order={order} linhas={linhas} posicao={i + 1} isCaixaria={isCaixaria} />
          </AbrirCe.Provider>
        ))}
      </ol>
    </>
  );
}

/** "Fígado Congelado · 2.600 kg": como a linha é chamada na hora de escolher. */
const nomeDaLinha = (d: Delivery) =>
  [(d.products ?? []).map((p) => p.name).join(', ') || `Entrega ${d.seq}`, d.weightKg != null ? fmtKg(d.weightKg) : null]
    .filter(Boolean)
    .join(' · ');

/** Um bloco por cliente; as linhas dele continuam guardadas separadas. */
function ClienteRow({
  order,
  linhas,
  posicao,
  isCaixaria,
}: {
  order: Order;
  linhas: Delivery[];
  posicao: number;
  isCaixaria: boolean;
}) {
  const [delivery] = linhas;
  const varias = linhas.length > 1;
  const semControle = isEscDelivery(order, delivery.name);
  // sem faturamento, a nota do Drive se repete em cada linha do cliente: entra uma vez só
  const notas = [
    ...new Map(
      linhas.flatMap((d) => invoicesForDelivery(order, d)).map((n) => [`${n.number}-${n.series}`, n]),
    ).values(),
  ];
  const produtos = linhas.flatMap((d) => d.products ?? []);
  const notasDosProdutos = notasPorProduto(linhas, (d) => invoicesForDelivery(order, d));
  const marcas = linhas.flatMap((d) =>
    (d.products ?? []).map(() =>
      varias
        ? [d.status === 'recusado' ? STATUS_LABEL.recusado : null, d.reason ? REASON_LABEL[d.reason] : null]
            .filter(Boolean)
            .join(' · ') || null
        : null,
    ),
  );
  const peso = linhas.some((d) => d.weightKg != null)
    ? linhas.reduce((soma, d) => soma + (d.weightKg ?? 0), 0)
    : null;
  const motivos = [...new Set(linhas.flatMap((d) => (d.reason ? [d.reason] : [])))];
  const agendado = linhas.find((d) => d.scheduledAt)?.scheduledAt ?? null;
  const [anomaliasAbertas, setAnomaliasAbertas] = useState<number[]>(() =>
    linhas.filter((d) => d.reason).map((d) => d.seq),
  );
  const [escolha, setEscolha] = useState<'recusado' | 'anomalia' | null>(null);

  const abrirAnomalia = (seqs: number[]) => setAnomaliasAbertas((atuais) => [...new Set([...atuais, ...seqs])]);

  const toggleStatus = (status: DeliveryStatus) => {
    if (status === 'recusado' && varias) {
      setEscolha((atual) => (atual === 'recusado' ? null : 'recusado'));
      return;
    }
    const next = statusAtivo(linhas, status) ? 'pendente' : status;
    if (next === 'recusado') abrirAnomalia([delivery.seq]);
    void patchDeliveries(order, alvosDoStatus(linhas, status).map((d) => d.seq), { status: next });
  };

  const clicarAnomalia = () => {
    if (varias) setEscolha((atual) => (atual === 'anomalia' ? null : 'anomalia'));
    else setAnomaliasAbertas((atuais) => (atuais.length ? [] : [delivery.seq]));
  };

  const recusar = (alvos: Delivery[]) => {
    const desfazer = alvos.every((d) => d.status === 'recusado');
    if (!desfazer) abrirAnomalia(alvos.map((d) => d.seq));
    void patchDeliveries(order, alvos.map((d) => d.seq), { status: desfazer ? statusAoDesfazer(linhas) : 'recusado' });
  };

  const marcada = (d: Delivery) =>
    escolha === 'recusado' ? d.status === 'recusado' : anomaliasAbertas.includes(d.seq);
  const escolher = (alvos: Delivery[]) => {
    if (escolha === 'recusado') return recusar(alvos);
    const fechar = alvos.every(marcada);
    const seqs = alvos.map((d) => d.seq);
    setAnomaliasAbertas((atuais) =>
      fechar ? atuais.filter((seq) => !seqs.includes(seq)) : [...new Set([...atuais, ...seqs])],
    );
  };

  return (
    <li className={`${statusDoCliente(linhas)}${semControle ? ' sem-controle' : ''}`}>
      <div className="delivery-main">
        <span className="seq">{posicao}</span>
        <div className="dest">
          <strong>{delivery.name}</strong>
          <span>
            {delivery.city}
            {delivery.uf ? `-${delivery.uf}` : ''}
            {peso != null ? ` · ${fmtKg(peso)}` : ''}
          </span>
          {delivery.eta && (
            <span
              className={`eta ${agendado ? 'anchored' : ''}`}
              title={
                agendado
                  ? `Agendado para ${fmtFullDate(agendado)} — as entregas seguintes partem dessa data`
                  : 'Estimativa: 1º cliente às 08:00 na data ENTREGA (que é a data da primeira entrega) + distância rodoviária real entre as cidades (estimativa offline como reserva), velocidade média e descarga configuradas em Importação. Depois das 18:00 o relógio passa para o dia seguinte às 08:00, sem pular sábado ou domingo'
              }
            >
              {agendado ? 'agendado' : 'previsão'} {fmtEta(delivery.eta, order.deliveryDate)}
            </span>
          )}
          {motivos.map((motivo) => (
            <em className="flag recusa dest-flag" key={motivo}>{REASON_LABEL[motivo]}</em>
          ))}
          {linhas.some((d) => d.lombador === true) && (
            <em className="flag lombador dest-flag">lombador</em>
          )}
        </div>
        <div className="status-actions">
          {(semControle
            ? (['em_rota', 'no_cliente', 'entregue'] as DeliveryStatus[])
            : STATUS_ACTIONS
          ).map((status) => (
            <button
              key={status}
              type="button"
              className={`status-btn ${status} ${statusAtivo(linhas, status) ? 'active' : ''}`}
              aria-expanded={status === 'recusado' && varias ? escolha === 'recusado' : undefined}
              title={
                statusAtivo(linhas, status)
                  ? semControle
                    ? 'Clique para voltar a pendente'
                    : 'Clique para voltar a pendente (a anomalia registrada continua)'
                  : semControle
                    ? STATUS_LABEL[status]
                    : status === 'entregue'
                      ? 'Entregue: o próximo cliente pendente passa a Em rota'
                      : status === 'recusado'
                        ? varias
                          ? 'Escolha o que foi recusado'
                          : 'Recusado: o próximo cliente pendente passa a Em rota'
                        : STATUS_LABEL[status]
              }
              onClick={() => toggleStatus(status)}
            >
              {STATUS_LABEL[status]}
            </button>
          ))}
          {!semControle && (
            <button
              type="button"
              className={`status-btn anomalia ${motivos.length ? 'active' : ''}`}
              aria-expanded={varias ? escolha === 'anomalia' : anomaliasAbertas.length > 0}
              title={
                motivos.length
                  ? `Anomalia registrada: ${motivos.map((m) => REASON_LABEL[m]).join(', ')}. Clique para abrir ou fechar o motivo.`
                  : 'Registrar anomalia sem mudar o status: pode ficar Entregue e com anomalia'
              }
              onClick={clicarAnomalia}
            >
              Anomalia
            </button>
          )}
        </div>
      </div>

      {varias && escolha && (
        <div className="field">
          <span className="field-label">{escolha === 'recusado' ? 'O que foi recusado?' : 'Anomalia em qual?'}</span>
          <div className="reason-row">
            {linhas.map((d) => (
              <button
                key={d.seq}
                type="button"
                className={`reason-btn ${marcada(d) ? 'active' : ''}`}
                aria-pressed={marcada(d)}
                onClick={() => escolher([d])}
              >
                {nomeDaLinha(d)}
              </button>
            ))}
            <button
              type="button"
              className={`reason-btn ${linhas.every(marcada) ? 'active' : ''}`}
              aria-pressed={linhas.every(marcada)}
              onClick={() => escolher(linhas)}
            >
              Todos
            </button>
          </div>
        </div>
      )}

      {(notas.length > 0 || produtos.length > 0) && (
        <DeliveryBilling products={produtos} invoices={notas} porProduto={notasDosProdutos} marcas={marcas} />
      )}

      {((isSchedulable(delivery.name) && (isCaixaria || exigeAgendamento(order.type, delivery.name))) || agendado) && (
        <ScheduleField order={order} linhas={linhas} />
      )}
      {order.type === 'PCS' && !semControle && (
        <LombadorField order={order} linhas={linhas} />
      )}
      {!semControle && <ObservationField order={order} linhas={linhas} />}
      {!semControle &&
        linhas
          .filter((d) => anomaliasAbertas.includes(d.seq))
          .map((d) => (
            <RefusalField key={d.seq} order={order} delivery={d} titulo={varias ? nomeDaLinha(d) : null} />
          ))}
    </li>
  );
}

function InvoiceChip({ invoice }: { invoice: BillingInvoice }) {
  const kind = invoiceKindOf(invoice);
  const pdfs = usePdfsDrive();
  const danfe = linkDanfe(pdfs, invoice.number, invoice.series);
  const titulo = [
    kind === 'devolucao'
      ? 'Nota de devolução: mercadoria que voltou deste cliente'
      : kind === 'revenda'
        ? 'Nota de revenda: mercadoria devolvida e vendida a outro cliente'
        : 'Nota fiscal de venda',
    invoice.series ? `série ${invoice.series}` : null,
    invoice.client,
    invoice.clientOfficial && invoice.clientOfficial !== invoice.client ? `cadastro: ${invoice.clientOfficial}` : null,
    invoice.city,
    invoice.date ? fmtFullDate(invoice.date) : null,
    fmtKg(invoice.kg),
    fmtMoney(invoice.value),
  ]
    .filter(Boolean)
    .join(' · ');
  const chipVenda = danfe
    ? (
        <a
          className={`invoice-chip ${kind} com-danfe`}
          href={danfe}
          target="_blank"
          rel="noreferrer"
          title={`Venda · Abrir o DANFE · ${titulo}`}
        >
          <FileDown size={12} aria-hidden="true" />
          Venda · NF {invoice.number}
        </a>
      )
    : (
        <span className={`invoice-chip ${kind}`} title={`Venda · ${titulo}`}>
          Venda · NF {invoice.number}
        </span>
      );
  const chipsRemessa = (invoice.remessas ?? []).map((remessa) => {
    const remessaDanfe = linkDanfe(pdfs, remessa.number, remessa.series);
    const remessaTitulo = `Remessa · NF ${remessa.number}${remessa.series ? ` · série ${remessa.series}` : ''}`;
    return remessaDanfe
      ? (
          <a
            key={`${remessa.number}-${remessa.series}`}
            className="invoice-chip venda com-danfe"
            href={remessaDanfe}
            target="_blank"
            rel="noreferrer"
            title={`Abrir o DANFE da remessa · ${remessaTitulo}`}
          >
            <FileDown size={12} aria-hidden="true" />
            Remessa · NF {remessa.number}
          </a>
        )
      : (
          <span key={`${remessa.number}-${remessa.series}`} className="invoice-chip venda" title={remessaTitulo}>
            Remessa · NF {remessa.number}
          </span>
        );
  });
  if (chipsRemessa.length) return <>{chipVenda}{chipsRemessa}</>;
  return (
    chipVenda
  );
}

function DeliveryBilling({
  products,
  invoices,
  porProduto,
  marcas,
}: {
  porProduto: BillingInvoice[][];
  marcas: (string | null)[];
  products: DeliveryProduct[];
  invoices: BillingInvoice[];
}) {
  const peso = products.reduce((soma, item) => soma + (item.kg ?? 0), 0);
  const caixas = products.reduce((soma, item) => soma + (item.boxes ?? 0), 0);
  const total = peso > 0 ? fmtKg(peso) : caixas > 0 ? `${caixas} cx` : '';
  const mostradas = new Set(porProduto.flat().map((invoice) => `${invoice.number}-${invoice.series}`));
  const invoicesWithoutProduct = invoices.filter((invoice) => !mostradas.has(`${invoice.number}-${invoice.series}`));
  const invoiceCount = invoices.reduce((count, invoice) => count + 1 + (invoice.remessas?.length ?? 0), 0);

  if (!products.length) {
    return (
      <div className="delivery-billing">
        <div className="unmatched-invoices" aria-label="Notas fiscais sem produtos no pedido">
          <span className="field-label">Notas fiscais da entrega</span>
          <div className="product-invoices">
            {invoices.map((invoice, index) => (
              <InvoiceChip invoice={invoice} key={`${invoice.number}-${index}`} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="delivery-billing">
      <details className="products" open={products.length <= 3}>
        <summary>
          {products.length} {products.length === 1 ? 'produto' : 'produtos'}
          {total ? ` · ${total}` : ''}
          {invoiceCount ? ` · ${invoiceCount} ${invoiceCount === 1 ? 'NF' : 'NFs'}` : ''}
        </summary>
        <div className="products-grid">
          <div className="products-heading" aria-hidden="true">
            <span>Produto · quantidade</span>
            <span>Nota fiscal correspondente</span>
          </div>
          <ul>
            {products.map((item, index) => {
              const productInvoices = porProduto[index];
              return (
                <li key={[item.code, index].join('-')}>
                  <div className="product-main">
                    <span className="product-code">{item.code}</span>
                    <span className="product-name">
                      {item.name}
                      {marcas[index] && <em className="flag recusa dest-flag">{marcas[index]}</em>}
                    </span>
                    <span className="product-kg">
                      {item.kg != null ? fmtKg(item.kg) : item.boxes != null ? `${item.boxes} cx` : ''}
                    </span>
                  </div>
                  <div className="product-invoices">
                    {productInvoices.length ? (
                      productInvoices.map((invoice, invoiceIndex) => (
                        <InvoiceChip
                          invoice={invoice}
                          key={`${invoice.number}-${invoiceIndex}`}
                        />
                      ))
                    ) : (
                      <span className="product-no-invoice">
                        {invoicesWithoutProduct.length ? 'Vínculo não identificado' : 'Sem NF'}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {invoicesWithoutProduct.length > 0 && (
            <div className="unmatched-invoices" aria-label="Notas sem produto identificado">
              <span className="field-label">Notas sem produto identificado</span>
              <div className="product-invoices">
                {invoicesWithoutProduct.map((invoice, index) => (
                  <InvoiceChip invoice={invoice} key={`${invoice.number}-${index}`} />
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

function OrderFields({ order }: { order: Order }) {
  return (
    <div className="order-fields">
      <OrderTextField order={order} field="plates" label="Placas" maxLength={80} />
      <label className="field order-field">
        <span className="field-label">Data-base da entrega</span>
        <DateInput
          value={order.deliveryDate ?? ''}
          label={`Data-base da entrega do pedido ${order.number}`}
          className="order-input date-input"
          onSave={(deliveryDate) => void patchOrderFields(order, { deliveryDate })}
        />
      </label>
      <OrderTextField
        order={order}
        field="branchInstruction"
        label="Instrução filial"
        maxLength={500}
        wide
      />
    </div>
  );
}


function OrderTextField({
  order,
  field,
  label,
  maxLength,
  wide = false,
  multiline = false,
  rows = 2,
}: {
  order: Order;
  field: 'plates' | 'branchInstruction' | 'history';
  label: string;
  maxLength: number;
  wide?: boolean;
  multiline?: boolean;
  rows?: number;
}) {
  const server = order[field] ?? '';
  const [draft, setDraft] = useState(server);
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(server);
  }, [server]);

  const save = () => {
    const text = (field === 'history' ? draft.replace(/s+$/, '') : draft.trim()).slice(0, maxLength);
    setDraft(text);
    if (text === server) return;
    const patch: OrderPatch = { [field]: text || null };
    if (field === 'branchInstruction' && text) {
      // a mesma Inst. Filial em dois cartões mistura as notas de uma carga com a de outra
      void db.orders
        .toArray()
        // sem a conferência (falha ao ler o aparelho) a instrução ainda é salva: a conferência é só um aviso
        .catch(() => [] as Order[])
        .then((pedidos) => {
          const outros = outrosComAInstrucao(pedidos, order.id, text);
          if (outros.length && !window.confirm(perguntaInstrucaoRepetida(text, outros))) {
            setDraft(server);
            return;
          }
          void patchOrderFields(order, patch);
        });
      return;
    }
    void patchOrderFields(order, patch);
  };

  const shared = {
    className: 'order-input',
    value: draft,
    maxLength,
    'aria-label': label,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setDraft(event.target.value),
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      save();
    },
  };

  return (
    <label className={`field order-field${wide ? ' order-field-wide' : ''}`}>
      <span className="field-label">{label}</span>
      {multiline ? (
        <textarea rows={rows} {...shared} />
      ) : (
        <input
          type="text"
          {...shared}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      )}
    </label>
  );
}

/** Resumo do ERP; informativo, não mexe no status das entregas. */

/** Data sem re-render a cada tecla: o input só é sincronizado quando não está em edição. */
function DateInput({
  value,
  label,
  className = 'date-input',
  onSave,
}: {
  value: string;
  label: string;
  className?: string;
  onSave: (value: string | null) => void;
}) {
  const [editando, setEditando] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editando && input.current) input.current.value = value;
  }, [value, editando]);

  return (
    <input
      ref={input}
      type="date"
      className={className}
      defaultValue={value}
      aria-label={label}
      onFocus={() => setEditando(true)}
      onBlur={(event) => {
        setEditando(false);
        const next = event.target.value || null;
        if ((next ?? '') !== value) onSave(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

function ScheduleField({ order, linhas }: { order: Order; linhas: Delivery[] }) {
  const atual = linhas.find((d) => d.scheduledAt)?.scheduledAt ?? '';
  const delivery = linhas[0];
  // grava em todas as linhas do cliente, mesmo quando só uma estava agendada
  const save = (scheduledAt: string | null) => {
    void patchDeliveries(order, linhas.map((d) => d.seq), { scheduledAt });
  };

  return (
    <div className={`field schedule ${atual ? 'set' : ''}`}>
      <span className="field-label">Agendamento</span>
      <DateInput
        value={atual}
        label={`Data do agendamento de ${delivery.name}`}
        onSave={save}
      />
      {atual ? (
        <button type="button" className="link-btn" onClick={() => save(null)}>
          remover
        </button>
      ) : (
        <button
          type="button"
          className="btn ghost small"
          onClick={() => save(order.deliveryDate ?? todayISO())}
        >
          Já agendado
        </button>
      )}
    </div>
  );
}

/** Pedidos com osso: o cliente já tem lombador? Sim/Não por cliente, sem mexer no status. */
function LombadorField({ order, linhas }: { order: Order; linhas: Delivery[] }) {
  const atual = linhas.find((d) => d.lombador != null)?.lombador ?? null;
  return (
    <div className={`field lombador ${atual != null ? 'set' : ''}`}>
      <span className="field-label">Já tem lombador?</span>
      {[true, false].map((option) => (
        <button
          key={String(option)}
          type="button"
          className={`reason-btn ${atual === option ? 'active' : ''}`}
          aria-pressed={atual === option}
          onClick={() =>
            void patchDeliveries(order, linhas.map((d) => d.seq), {
              lombador: atual === option ? null : option,
            })
          }
        >
          {option ? 'Sim' : 'Não'}
        </button>
      ))}
    </div>
  );
}

function ObservationField({ order, linhas }: { order: Order; linhas: Delivery[] }) {
  const [aberto, setAberto] = useState(false);
  const delivery = linhas[0];
  const atual = [...new Set(linhas.flatMap((d) => (d.observation ? [d.observation] : [])))].join(' · ');
  const gravar = (observation: string | null) =>
    void patchDeliveries(order, linhas.map((d) => d.seq), { observation });

  const salvar = (value: string) => {
    const texto = value.trim().slice(0, 500);
    if (texto !== atual) gravar(texto || null);
  };

  if (!aberto && atual) {
    return (
      <div className="obs-line">
        <span className="field-label">Observação</span>
        <span className="obs-text">{atual}</span>
        <button type="button" className="link-btn" onClick={() => setAberto(true)}>
          editar
        </button>
      </div>
    );
  }
  if (!aberto) {
    return (
      <button type="button" className="link-btn obs-open" onClick={() => setAberto(true)}>
        + Observação
      </button>
    );
  }
  return (
    <div className="field observation">
      <span className="field-label">Observação</span>
      <textarea
        className="obs-input"
        rows={2}
        maxLength={500}
        placeholder="Ex.: cliente só recebe até 11h; carga conferida por João…"
        defaultValue={atual}
        aria-label={`Observação da entrega de ${delivery.name}`}
        onBlur={(event) => {
          salvar(event.target.value);
          setAberto(false);
        }}
      />
      {atual && (
        <button
          type="button"
          className="link-btn"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setAberto(false);
            gravar(null);
          }}
        >
          limpar
        </button>
      )}
    </div>
  );
}

function RefusalField({ order, delivery, titulo }: { order: Order; delivery: Delivery; titulo: string | null }) {
  const patch = (changes: DeliveryPatch) => void patchDelivery(order, delivery.seq, changes);

  // com o motivo já marcado, o cartão mostra só o resumo; abre no clique
  const [aberto, setAberto] = useState(!delivery.reason);
  const arquivos = (delivery.attachments ?? []).filter((item) => item.kind === 'arquivo').length;
  const resumo = [
    delivery.reason ? REASON_LABEL[delivery.reason] : 'sem motivo',
    arquivos ? `${arquivos} arquivo${arquivos === 1 ? '' : 's'}` : '',
    delivery.resale ? 'revenda' : '',
  ].filter(Boolean);

  return (
    <div className="field refusal">
      <button type="button" className="recolhe" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
        <span className="recolhe-titulo">Anomalia{titulo ? ` · ${titulo}` : ''}</span>
        <span className="recolhe-resumo">{resumo.join(' · ')}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {aberto && (
        <div className="refusal-corpo">
      <div className="reason-row">
        <select
          className="reason-select"
          value={delivery.reason ?? ''}
          aria-label="Motivo da anomalia"
          onChange={(event) => {
            const next = (event.target.value || null) as RefusalReason | null;
            const changes: DeliveryPatch = { reason: next };
            if (next !== 'outro') changes.note = null;
            patch(changes);
          }}
        >
          <option value="">selecione o motivo</option>
          {REASON_GROUPS.map((group) => (
            <optgroup key={group} label={group}>
              {REFUSAL_REASONS.filter((reason) => reason.group === group).map((reason) => (
                <option key={reason.key} value={reason.key}>
                  {reason.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {delivery.reason && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => patch({ reason: null, note: null })}
          >
            limpar motivo
          </button>
        )}
      </div>

      {delivery.reason === 'outro' && (
        <input
          type="text"
          className="reason-text"
          placeholder="Descreva o motivo"
          defaultValue={delivery.note ?? ''}
          onBlur={(event) => {
            const value = event.target.value.trim();
            if (value !== (delivery.note ?? '')) patch({ note: value || null });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
      )}

      <div className="resale-row">
        <span className="field-label">Vai ter revenda?</span>
        {[true, false].map((option) => (
          <button
            key={String(option)}
            type="button"
            className={`reason-btn ${delivery.resale === option ? 'active' : ''}`}
            onClick={() =>
              patch({
                resale: delivery.resale === option ? null : option,
                resaleDate: null,
              })
            }
          >
            {option ? 'Sim' : 'Não'}
          </button>
        ))}
        {delivery.resale === true && (
          <DateInput
            value={delivery.resaleDate ?? ''}
            label="Data prevista da revenda"
            onSave={(resaleDate) => patch({ resaleDate })}
          />
        )}
        {delivery.resale === true && !delivery.resaleDate && (
          <span className="field-hint">informe a data da revenda</span>
        )}
      </div>

      <AttachmentField order={order} delivery={delivery} />
        </div>
      )}
    </div>
  );
}

const fmtBytes = (bytes: number) =>
  bytes >= 1_048_576
    ? `${(bytes / 1_048_576).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function AttachmentField({ order, delivery }: { order: Order; delivery: Delivery }) {
  const sync = useSyncExternalStore(subscribeSync, syncSnapshot);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removendo, setRemovendo] = useState<string | null>(null);
  const { abrir: abrirCe, versao: versaoCe } = useContext(AbrirCe);
  const [ces, setCes] = useState<{ id: number; nf: string }[]>([]);
  useEffect(() => {
    let ativo = true;
    api
      .anomaliasDaEntrega(order.id, delivery.seq)
      .then((lista) => ativo && setCes(lista))
      .catch(() => undefined); // sem conexão: fica só o botão de salvar
    return () => {
      ativo = false;
    };
  }, [order.id, delivery.seq, versaoCe]);
  const stored = delivery.attachments ?? [];
  const files = stored.filter((item) => item.kind === 'arquivo');
  const resumo = stored.find((item) => item.kind === 'resumo');
  const pendingJobs =
    useLiveQuery(() => db.files.where('orderId').equals(order.id).toArray(), [order.id]) ?? [];
  const queued = pendingJobs.filter((job) => job.seq === delivery.seq);
  const upload = sync.upload;
  const uploading = upload && queued.some((job) => job.id === upload.id) ? upload : null;

  const addFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!selected.length) return;
    const problems: string[] = [];
    for (const file of selected) {
      const error = await queueAttachmentFile(order.id, delivery.seq, file);
      if (error) problems.push(error);
    }
    setFeedback(problems.length ? problems.join(' · ') : null);
  };

  const removeFile = async (item: Attachment) => {
    if (!window.confirm(`Excluir "${item.name}" da pasta da semana?`)) return;
    setFeedback(null);
    setSaveMsg(null);
    setRemovendo(item.id);
    try {
      await deleteAnomalyFile(order.id, item.id);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'não foi possível excluir o arquivo');
    } finally {
      setRemovendo(null);
    }
  };

  const salvarNaPasta = async () => {
    setSaving(true);
    setFeedback(null);
    setSaveMsg(null);
    try {
      const result = await saveAnomalyToFolder(order.id, delivery.seq);
      const partes = [`${result.saved} arquivo${result.saved === 1 ? '' : 's'} na pasta da semana`];
      if (result.pending)
        partes.push(`${result.pending} ainda na fila (pasta de relatórios fora do ar)`);
      if (result.folder) partes.push(result.folder);
      const nf = result.anomaliasNf;
      if (nf?.criadas.length) partes.push(`anomalia de NF criada: ${nf.criadas.map((a) => a.nf).join(', ')}`);
      else if (nf?.reaproveitadas.length) partes.push(`já em Anomalias de NF: ${nf.reaproveitadas.map((a) => a.nf).join(', ')}`);
      if (nf?.motivos.length) partes.push(nf.motivos.join('; '));
      setSaveMsg(partes.join(' · '));
      const daNf = nf ? [...nf.criadas, ...nf.reaproveitadas] : [];
      if (daNf.length) setCes(daNf);
      // primeira vez e uma nota só: vai direto para a CE; com várias, a pessoa escolhe qual
      if (!ces.length && daNf.length === 1) abrirCe(daNf[0].id);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'não foi possível salvar a anomalia');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="attachments">
      <div className="attach-actions">
        <label className="btn ghost small file-btn">
          Anexar fotos, PDF, planilha
          <input type="file" multiple accept={ATTACHMENT_ACCEPT} onChange={addFiles} />
        </label>
        <label className="btn ghost small file-btn">
          Tirar foto
          <input type="file" accept="image/*" capture="environment" onChange={addFiles} />
        </label>
        <button
          type="button"
          className="btn small"
          onClick={() => void salvarNaPasta()}
          disabled={!delivery.reason || saving || Boolean(uploading)}
          title={
            delivery.reason
              ? 'Grava os arquivos e o resumo na pasta da semana'
              : 'Marque o motivo da anomalia antes de salvar'
          }
        >
          {saving ? 'Salvando…' : ces.length ? 'Salvar na pasta da semana' : 'Salvar e abrir CE'}
        </button>
        {ces.map((ce) => (
          <button key={ce.id} type="button" className="btn small" onClick={() => abrirCe(ce.id)}>
            {ces.length > 1 ? `Abrir CE · NF ${ce.nf}` : 'Abrir CE'}
          </button>
        ))}
      </div>
      {feedback && <p className="attach-error">{feedback}</p>}
      {saveMsg && <p className="attach-save-msg">{saveMsg}</p>}

      <ul className="attach-list">
        {files.map((item) => (
          <AttachmentRow
            key={item.id}
            item={item}
            deleting={removendo === item.id}
            onDelete={() => void removeFile(item)}
          />
        ))}
        {queued.map((job) => {
          const enviando = uploading && uploading.id === job.id ? uploading.percent : null;
          return (
            <li key={`fila-${job.id}`} className="attach-item fila">
              <span
                className={`attach-icon ${isPhoto(job.mime) ? 'photo' : 'doc'}`}
                aria-hidden="true"
              />
              <span className="attach-name">{job.name}</span>
              <span className="attach-meta">
                {fmtBytes(job.bytes)} ·{' '}
                {job.error
                  ? `falha: ${job.error}`
                  : enviando != null
                    ? `enviando ${enviando}%`
                    : 'aguardando envio'}
              </span>
              {enviando != null && (
                <span
                  className="attach-progress"
                  role="progressbar"
                  aria-label={`Enviando ${job.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={enviando}
                >
                  <span style={{ width: `${enviando}%` }} />
                </span>
              )}
              <button
                type="button"
                className="link-btn"
                onClick={() => job.id != null && void removeQueuedFile(job.id)}
              >
                cancelar
              </button>
            </li>
          );
        })}
      </ul>

      {resumo && (
        <p className="attach-resumo">
          {resumo.status === 'no_s' ? (
            <>
              Resumo em PDF gerado:{' '}
              <a href={attachmentUrl(resumo.id)} target="_blank" rel="noreferrer">
                {resumo.name}
              </a>
            </>
          ) : (
            `Resumo em PDF na fila: ${resumo.name}`
          )}
        </p>
      )}
    </div>
  );
}

function AttachmentRow({
  item,
  deleting,
  onDelete,
}: {
  item: Attachment;
  deleting: boolean;
  onDelete: () => void;
}) {
  const openable = item.status !== 'fila' && item.status !== 'erro';
  return (
    <li className={`attach-item ${item.status}`}>
      <span className={`attach-icon ${isPhoto(item.mime) ? 'photo' : 'doc'}`} aria-hidden="true" />
      {openable ? (
        <a className="attach-name" href={attachmentUrl(item.id)} target="_blank" rel="noreferrer">
          {item.name}
        </a>
      ) : (
        <span className="attach-name">{item.name}</span>
      )}
      <span className="attach-meta">
        {fmtBytes(item.bytes)} · {ATTACHMENT_STATUS_LABEL[item.status]}
      </span>
      <button
        type="button"
        className="link-btn attach-delete"
        onClick={onDelete}
        disabled={deleting}
        title="Excluir este arquivo da pasta da semana"
      >
        {deleting ? 'excluindo…' : 'excluir'}
      </button>
    </li>
  );
}
