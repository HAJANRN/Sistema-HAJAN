import { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { api } from '../api';
import { db } from '../db';
import {
  faltaPedirDados,
  instrucaoDoPedido,
  montarEmailDadosFaturamento,
  notasDeVenda,
  unidadeDoPedido,
  veiculoDoPedido,
} from '../cargas/dadosFaturamento';
import { linkGmail } from '../emissor/emailCarro';
import type { Order } from '../types';
import { fmtDate } from '../utils';

/** Botão do pedido de carne com osso; vale mesmo quando o sistema não ligou as notas ao pedido. */
export function BotaoDadosFaturamento({ order }: { order: Order }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className="order-open botao-atraso" onClick={() => setAberto(true)}>
        <Mail size={16} aria-hidden="true" />
        Pedir dados do faturamento
      </button>
      {faltaPedirDados(order) && <span className="recusa-flag">falta pedir dados</span>}
      {order.dadosFaturamentoEm && <span className="hint">pedido em {fmtDate(order.dadosFaturamentoEm.slice(0, 10))}</span>}
      {aberto && <EmailDadosFaturamento order={order} onFechar={() => setAberto(false)} />}
    </>
  );
}

function EmailDadosFaturamento({ order, onFechar }: { order: Order; onFechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [unidade, setUnidade] = useState({ sigla: order.route, emails: '', copia: '' });
  const [veiculo, setVeiculo] = useState(() => veiculoDoPedido(order));
  const [instrucao, setInstrucao] = useState(() => instrucaoDoPedido(order));
  const [nfs, setNfs] = useState(() => String(notasDeVenda(order).length || ''));
  /** null enquanto a pessoa não mexeu: o campo acompanha o que o sistema sabe. */
  const [para, setPara] = useState<string | null>(null);
  const [cc, setCc] = useState<string | null>(null);
  const [editado, setEditado] = useState<{ assunto?: string; corpo?: string }>({});
  const [aviso, setAviso] = useState('');
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  useEffect(() => {
    let ativo = true;
    api
      .cadastrosListar('unidades', { limite: 500 })
      .then(({ itens }) => {
        if (!ativo) return;
        const achada = unidadeDoPedido(itens, order.route);
        setUnidade(achada);
        if (!achada.emails) setAviso(`A unidade ${order.route} não tem e-mail no cadastro. Digite em "Para".`);
      })
      .catch(() => {
        if (ativo) setAviso('Não consegui buscar o e-mail da unidade. Digite em "Para".');
      });
    return () => {
      ativo = false;
    };
  }, [order.route]);

  const pronto = montarEmailDadosFaturamento(order, {
    sigla: unidade.sigla,
    veiculo,
    hora: new Date().getHours(),
    instrucao,
    nfs: Number(nfs) || 0,
  });
  const assunto = editado.assunto ?? pronto.assunto;
  const corpo = editado.corpo ?? pronto.corpo;
  const destinatarios = para ?? unidade.emails;
  const copias = cc ?? unidade.copia;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`${assunto}\n\n${corpo}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  };

  /** Tira o "falta enviar"; o Gmail abre mesmo se o registro falhar. */
  const registrar = () => {
    api
      .marcarDadosFaturamento(order.id)
      .then(({ dadosFaturamentoEm }) => db.orders.update(order.id, { dadosFaturamentoEm }))
      .catch((e: unknown) => setAviso(`O Gmail abriu, mas não consegui anotar o envio: ${e instanceof Error ? e.message : 'erro desconhecido'}`));
  };

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo email-atraso"
      aria-labelledby="dados-faturamento-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <div className="email-carro">
        <h3 id="dados-faturamento-titulo">
          Dados do faturamento · PÇS {order.number} {unidade.sigla}
        </h3>
        <label>
          <span>Instrução</span>
          <input
            value={instrucao}
            onChange={(event) => {
              setInstrucao(event.target.value);
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Quantidade de NFs de venda</span>
          <input
            type="number"
            min="0"
            value={nfs}
            onChange={(event) => {
              setNfs(event.target.value);
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Veículo</span>
          <select
            value={veiculo}
            onChange={(event) => {
              setVeiculo(event.target.value);
              setEditado({});
            }}
          >
            <option value="">Não informar</option>
            <option>Bi-truck</option>
            <option>Carreta</option>
          </select>
        </label>
        <label>
          <span>Para</span>
          <input value={destinatarios} onChange={(event) => setPara(event.target.value)} />
        </label>
        <label>
          <span>Cc</span>
          <input value={copias} onChange={(event) => setCc(event.target.value)} />
        </label>
        {aviso && <p className="hint" role="status">{aviso}</p>}
        <label>
          <span>Assunto</span>
          <input value={assunto} onChange={(event) => setEditado((e) => ({ ...e, assunto: event.target.value }))} />
        </label>
        <label>
          <span>Mensagem</span>
          <textarea rows={14} value={corpo} onChange={(event) => setEditado((e) => ({ ...e, corpo: event.target.value }))} />
        </label>
        <div className="emissor-acoes">
          <a className="btn" href={linkGmail({ para: destinatarios, cc: copias, assunto, corpo })} target="_blank" rel="noreferrer" onClick={registrar}>
            Abrir no Gmail
          </a>
          <button type="button" className="btn ghost" onClick={() => void copiar()}>
            {copiado ? 'Copiado' : 'Copiar'}
          </button>
          <button type="button" className="btn ghost" onClick={onFechar}>
            Fechar
          </button>
        </div>
      </div>
    </dialog>
  );
}
