import { useState } from 'react';
import { ChevronDown, FileDown } from 'lucide-react';
import { agruparPorCliente, saoNotas, type GrupoDeCliente } from '../cargas/faturamento';
import {
  REASON_LABEL,
  STATUS_LABEL,
  deliveryHasProduct,
  invoiceKindOf,
  invoicesForDelivery,
  isEscDelivery,
  type Delivery,
  type Order,
} from '../types';
import { fmtDate, fmtEta, fmtMoney } from '../utils';
import { linkDanfe, usePdfsDrive } from './NotasDrive';
import { useRomaneios } from './useRomaneios';

interface Props {
  order: Order;
  product: string | null;
  productName: string | null;
}

const itensDe = (delivery: Delivery) => (delivery.products ?? []).map((p) => p.name).join(', ');

/** "Capa Filé ×3 · Língua ×1": em quantas entregas do cliente vai cada produto. */
const resumoDosItens = (entregas: Delivery[]) => {
  const nomes = entregas.flatMap((e) => [...new Set((e.products ?? []).map((p) => p.name))]);
  return [...new Set(nomes)].map((nome) => `${nome} ×${nomes.filter((n) => n === nome).length}`).join(' · ');
};

/** Lista de entregas do cartão; o cliente que se repete vira uma linha só, que abre no detalhe. */
export function EntregasDoCartao({ order, product, productName }: Props) {
  const pdfs = usePdfsDrive();
  const romaneios = useRomaneios();
  const comRomaneio = order.type === 'PCS' ? (romaneios[order.number] ?? []) : [];
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});

  /** Botões das notas, sem repetir a nota que cobre mais de uma entrega. */
  const botoesDeNota = (entregas: Delivery[]) => {
    const notas = entregas.flatMap((entrega) => invoicesForDelivery(order, entrega));
    const vistas = new Map<string, { nota: (typeof notas)[number]; numero: string; serie: string | null; remessa: boolean }>();
    for (const nota of notas) {
      vistas.set(`${nota.number}-${nota.series}`, { nota, numero: nota.number, serie: nota.series, remessa: false });
      for (const r of nota.remessas ?? []) {
        vistas.set(`${r.number}-${r.series}`, { nota, numero: r.number, serie: r.series, remessa: true });
      }
    }
    if (!vistas.size) return null;
    return (
      <span className="mini-notas">
        {[...vistas].map(([chave, { nota, numero, serie, remessa }]) => {
          const tipo = remessa ? 'venda' : invoiceKindOf(nota);
          const danfe = linkDanfe(pdfs, numero, serie);
          const titulo = [
            remessa ? 'Nota fiscal de remessa' : 'Nota fiscal de venda',
            serie ? `série ${serie}` : null,
            nota.date ? fmtDate(nota.date) : null,
            fmtMoney(nota.value),
          ].filter(Boolean).join(' · ');
          const rotulo = `${remessa ? 'Remessa' : 'Venda'} · NF ${numero}`;
          return danfe ? (
            <a className={`mini-nf ${tipo} com-danfe`} key={chave} href={danfe} target="_blank" rel="noreferrer" title={`Abrir o DANFE · ${titulo}`}>
              <FileDown size={11} aria-hidden="true" />
              {rotulo}
            </a>
          ) : (
            <span className={`mini-nf ${tipo}`} key={chave} title={titulo}>
              {rotulo}
            </span>
          );
        })}
      </span>
    );
  };

  const linha = (delivery: Delivery, noGrupo: boolean, semNotas = false, nota?: number) => {
      const temProduto = Boolean(product && deliveryHasProduct(delivery, product));
        return (
        <li
          key={delivery.seq}
          className={!noGrupo && isEscDelivery(order, delivery.name) ? 'sem-controle' : ''}
          title={[delivery.name, delivery.city, STATUS_LABEL[delivery.status]].filter(Boolean).join(' · ')}
        >
          <span className={`dot ${delivery.status}`} aria-hidden="true" />
          <span className="mini-client">
            <span className="mini-name">{noGrupo ? itensDe(delivery) || `Entrega ${delivery.seq}` : delivery.name}</span>
          </span>
          <span className="mini-city">
            {noGrupo ? (nota ? `nota ${nota}` : `entrega ${delivery.seq}`) : delivery.city}
            {delivery.eta ? ` · ${fmtEta(delivery.eta, order.deliveryDate)}` : ''}
          </span>
          {/* Linha própria: com venda e remessa, os dois botões não cabem ao lado do nome. */}
          {!semNotas && botoesDeNota([delivery])}
          {comRomaneio.includes(delivery.seq) && (
            <span className="mini-notas">
              <a className="mini-nf venda com-danfe" href={`/api/romaneios/${order.number}/${delivery.seq}`} target="_blank" rel="noreferrer" title="Abrir as páginas deste cliente no romaneio">
                <FileDown size={11} aria-hidden="true" />
                Romaneio
              </a>
            </span>
          )}
          {(delivery.scheduledAt ||
            delivery.reason ||
            delivery.resale === true ||
            delivery.lombador === true ||
            temProduto) && (
            <span className="mini-flags">
              {temProduto && productName && (
                <em className="flag produto" title={`Contém ${productName}`}>
                  {productName}
                </em>
              )}
              {delivery.scheduledAt && <em className="flag agenda">agendada</em>}
              {delivery.reason && (
                <em className="flag recusa">{REASON_LABEL[delivery.reason]}</em>
              )}
              {delivery.resale === true && <em className="flag revenda">revenda</em>}
              {delivery.lombador === true && <em className="flag lombador">lombador</em>}
            </span>
          )}
        </li>
    );
  };

  const grupo = (doCliente: GrupoDeCliente) => {
    const { chave, nome, cidade, entregas } = doCliente;
    const notasDaParada = saoNotas(order, doCliente);
    const temProduto = Boolean(product && entregas.some((e) => deliveryHasProduct(e, product)));
    const aberto = abertos[chave] ?? temProduto;
    const anomalias = entregas.filter((e) => e.reason).length;
    const agendadas = entregas.filter((e) => e.scheduledAt).length;
    const revendas = entregas.filter((e) => e.resale === true).length;
    const lombadores = entregas.filter((e) => e.lombador === true).length;
    // sem faturamento, a nota do Drive vale para todas as entregas do cliente: mostra uma vez só
    const chaveDasNotas = (e: Delivery) => invoicesForDelivery(order, e).map((n) => `${n.number}-${n.series}`).join();
    const notasIguais = entregas.every((e) => chaveDasNotas(e) === chaveDasNotas(entregas[0]));
    return (
      <li key={chave} className={`mini-grupo ${entregas.every((e) => isEscDelivery(order, e.name)) ? 'sem-controle' : ''}`}>
        <button type="button" aria-expanded={aberto} onClick={() => setAbertos({ ...abertos, [chave]: !aberto })}>
          <span className="mini-pontos">
            {entregas.map((e) => (
              <span key={e.seq} className={`dot ${e.status}`} title={STATUS_LABEL[e.status]} />
            ))}
          </span>
          <span className="mini-name">{nome}</span>
          <span className="mini-city">{cidade}</span>
          <span className="mini-contagem">
            {entregas.length} {notasDaParada ? 'notas' : 'entregas'}
            <ChevronDown size={13} aria-hidden="true" />
          </span>
        </button>
        <span className="mini-itens">{resumoDosItens(entregas)}</span>
        {(!aberto || notasIguais) && botoesDeNota(entregas)}
        {!aberto && (anomalias > 0 || agendadas > 0 || revendas > 0 || lombadores > 0) && (
          <span className="mini-flags">
            {agendadas > 0 && <em className="flag agenda">{agendadas} agendada{agendadas === 1 ? '' : 's'}</em>}
            {anomalias > 0 && <em className="flag recusa">{anomalias} anomalia{anomalias === 1 ? '' : 's'}</em>}
            {revendas > 0 && <em className="flag revenda">{revendas} revenda{revendas === 1 ? '' : 's'}</em>}
            {lombadores > 0 && <em className="flag lombador">lombador</em>}
          </span>
        )}
        {aberto && <ul>{entregas.map((e, i) => linha(e, true, notasIguais, notasDaParada ? i + 1 : undefined))}</ul>}
      </li>
    );
  };

  return (
    <ul className="mini-deliveries">
      {agruparPorCliente(order.deliveries).map((g) => (g.entregas.length > 1 ? grupo(g) : linha(g.entregas[0], false)))}
    </ul>
  );
}
