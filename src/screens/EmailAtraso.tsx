import { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { api } from '../api';
import { clientesDoPedido, juntarPlacas, montarEmailAtraso, type ClienteDoPedido } from '../cargas/emailAtraso';
import { useTransporteNotas } from '../cargas/transporte';
import { linkGmail } from '../emissor/emailCarro';
import type { Order } from '../types';

const chaveNome = (unidade: string) => `hajan-responsavel-${unidade}`;

/** Botão da tela do pedido de caixaria e de SPG; junta as placas do pedido e as das notas da instrução. */
export function BotaoEmailAtraso({ order, aoMudar, rotulo = 'E-mail de atraso' }: { order: Order; aoMudar?: () => void; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const transporte = useTransporteNotas(order.billing?.instructionCode ?? order.branchInstruction);
  return (
    <>
      <button type="button" className="order-open botao-atraso" onClick={() => setAberto(true)}>
        <Mail size={16} aria-hidden="true" />
        {rotulo}
      </button>
      {aberto && (
        <EmailAtraso order={order} placas={juntarPlacas(order.plates, transporte?.placas.join(' '))} aoMudar={aoMudar} onFechar={() => setAberto(false)} />
      )}
    </>
  );
}

/** Prepara o e-mail de atraso de um cliente do pedido, para revisar e abrir no Gmail. */
function EmailAtraso({ order, placas, aoMudar, onFechar }: { order: Order; placas: string; aoMudar?: () => void; onFechar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const clientes = clientesDoPedido(order);
  const [indice, setIndice] = useState(0);
  const [responsavel, setResponsavel] = useState(() => localStorage.getItem(chaveNome(order.route)) ?? '');
  const [vencimento, setVencimento] = useState('');
  const [para, setPara] = useState('');
  const [aviso, setAviso] = useState('');
  const [copiado, setCopiado] = useState(false);
  /** null enquanto a pessoa não mexeu: o texto acompanha os campos de cima. */
  const [editado, setEditado] = useState<{ assunto?: string; corpo?: string; notas?: string }>({});

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  useEffect(() => {
    let ativo = true;
    api
      .cadastrosListar('unidades', { q: order.route, limite: 50 })
      .then(({ itens }) => {
        if (!ativo) return;
        const emails = String(itens.find((u) => u.sigla === order.route)?.emails ?? '');
        setPara((atual) => atual || emails);
        if (!emails) setAviso(`A unidade ${order.route} não tem e-mail no cadastro. Digite em "Para".`);
      })
      .catch(() => {
        if (ativo) setAviso('Não consegui buscar o e-mail da unidade. Digite em "Para".');
      });
    return () => {
      ativo = false;
    };
  }, [order.route]);

  const base: ClienteDoPedido = clientes[indice] ?? { apelido: '', cliente: '', codigo: '', notas: [] };
  const cliente = editado.notas === undefined ? base : { ...base, notas: editado.notas.split(/[\s,;/]+/).filter(Boolean) };
  const pronto = montarEmailAtraso({
    ...cliente,
    tipo: order.type,
    numero: order.number,
    unidade: order.route,
    embarque: order.shipDate ?? order.billing?.shipAt ?? null,
    placas,
    vencimento,
    responsavel,
    hora: new Date().getHours(),
  });
  const assunto = editado.assunto ?? pronto.assunto;
  const corpo = editado.corpo ?? pronto.corpo;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`${assunto}\n\n${corpo}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  };

  /** Guarda o e-mail na lista de prorrogações do pedido; o Gmail abre mesmo se o registro falhar. */
  const registrar = () => {
    const notas = [...new Set(cliente.notas.map((n) => n.replace(/[.-]/g, '')).filter((n) => /^\d+$/.test(n)))];
    if (!notas.length) return;
    api
      .registrarProrrogacao({ etapa: 'pedido', tipo: order.type, numero: String(order.number), rota: order.route, cliente: base.apelido, notas, assunto })
      .then(() => aoMudar?.())
      .catch((e: unknown) => setAviso(`O Gmail abriu, mas não consegui registrar o e-mail: ${e instanceof Error ? e.message : 'erro desconhecido'}`));
  };

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo email-atraso"
      aria-labelledby="email-atraso-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <div className="email-carro">
        <h3 id="email-atraso-titulo">
          Atraso na entrega · {order.type} {order.number} {order.route}
        </h3>
        <label>
          <span>Cliente que reclamou</span>
          <select
            value={indice}
            onChange={(event) => {
              setIndice(Number(event.target.value));
              setEditado({});
            }}
          >
            {clientes.map((c, i) => (
              <option key={`${c.apelido}-${i}`} value={i}>
                {c.apelido}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Notas fiscais</span>
          <input
            value={editado.notas ?? base.notas.join(' / ')}
            placeholder="Digite o número da nota"
            onChange={(event) => setEditado({ notas: event.target.value })}
          />
        </label>
        <label>
          <span>Vencimento do boleto</span>
          <input
            type="date"
            value={vencimento}
            onChange={(event) => {
              setVencimento(event.target.value);
              setEditado(({ notas }) => ({ notas }));
            }}
          />
        </label>
        <label>
          <span>Nome do responsável na unidade</span>
          <input
            value={responsavel}
            onChange={(event) => {
              setResponsavel(event.target.value);
              localStorage.setItem(chaveNome(order.route), event.target.value);
              setEditado(({ notas }) => ({ notas }));
            }}
          />
        </label>
        <label>
          <span>Para</span>
          <input value={para} onChange={(event) => setPara(event.target.value)} />
        </label>
        {aviso && <p className="hint" role="status">{aviso}</p>}
        <label>
          <span>Assunto</span>
          <input value={assunto} onChange={(event) => setEditado((e) => ({ ...e, assunto: event.target.value }))} />
        </label>
        <label>
          <span>Mensagem</span>
          <textarea rows={12} value={corpo} onChange={(event) => setEditado((e) => ({ ...e, corpo: event.target.value }))} />
        </label>
        <div className="emissor-acoes">
          <a className="btn" href={linkGmail({ para, cc: '', assunto, corpo })} target="_blank" rel="noreferrer" onClick={registrar}>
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
