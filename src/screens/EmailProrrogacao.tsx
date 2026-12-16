import { useEffect, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import { api } from '../api';
import { clientesDoPedido } from '../cargas/emailAtraso';
import { escolherLoja, montarEmailProrrogacao, notasDoPedido, type Loja } from '../cargas/emailProrrogacao';
import { listaDeNotas } from '../cargas/chamadoProrrogacao';
import { linkGmail } from '../emissor/emailCarro';
import type { Order } from '../types';

const CHAVE_PARA = 'hajan-prorrogacao-para';
const CHAVE_UNIDADE = 'hajan-prorrogacao-unidade';
const chaveLoja = (cliente: string) => `hajan-prorrogacao-loja-${cliente}`;

/** Botão da tela do pedido de charque, SPG e caixaria. */
export function BotaoEmailProrrogacao({ order, aoMudar, rotulo = 'E-mail de prorrogação' }: { order: Order; aoMudar?: () => void; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className="order-open botao-atraso botao-prorrogacao" onClick={() => setAberto(true)}>
        <Mail size={16} aria-hidden="true" />
        {rotulo}
      </button>
      {aberto && <EmailProrrogacao order={order} aoMudar={aoMudar} onFechar={() => setAberto(false)} />}
    </>
  );
}

/** Prepara o pedido de prorrogação de um cliente, para revisar e abrir no Gmail. */
function EmailProrrogacao({ order, onFechar, aoMudar }: { order: Order; onFechar: () => void; aoMudar?: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const clientes = clientesDoPedido(order);
  const [indice, setIndice] = useState(0);
  const [lojas, setLojas] = useState<Loja[]>([]);
  const [lojaId, setLojaId] = useState('');
  const [dias, setDias] = useState('');
  const [notas, setNotas] = useState<string | null>(null);
  const [unidade, setUnidade] = useState(() => localStorage.getItem(CHAVE_UNIDADE) ?? 'LIN/LIF');
  const [para, setPara] = useState(() => localStorage.getItem(CHAVE_PARA) ?? '');
  const [aviso, setAviso] = useState('');
  const [copiado, setCopiado] = useState(false);
  /** Texto mexido à mão; volta a acompanhar os campos quando um deles muda. */
  const [editado, setEditado] = useState<{ assunto?: string; corpo?: string }>({});

  const cliente = clientes[indice] ?? { apelido: '', cliente: '', codigo: '', notas: [] };
  const { apelido, codigo: codigoDaNota, cliente: nomeDoCliente } = cliente;

  useEffect(() => {
    const el = dialogo.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);

  // as lojas do cadastro com o mesmo nome: é de lá que saem o código e o CNPJ
  useEffect(() => {
    let ativo = true;
    setLojas([]);
    setLojaId('');
    setAviso('');
    if (!apelido) return;
    api
      .cadastrosListar('lojas', { q: codigoDaNota || apelido, limite: 50 })
      .then(({ itens }) => {
        if (!ativo) return;
        const achadas = itens.map((i) => ({ id: Number(i.id), codigo: String(i.codigo ?? ''), nome: String(i.nome ?? ''), cnpj: String(i.cnpj ?? '') }));
        const escolhida = escolherLoja(achadas, codigoDaNota, localStorage.getItem(chaveLoja(nomeDoCliente)));
        setLojas(achadas);
        setLojaId(escolhida ? String(escolhida.id) : '');
        setAviso(achadas.length ? '' : 'Cliente não achado no cadastro: digite o CNPJ no texto.');
      })
      .catch(() => {
        if (ativo) setAviso('Não consegui buscar o cadastro: digite o CNPJ no texto.');
      });
    return () => {
      ativo = false;
    };
  }, [apelido, codigoDaNota, nomeDoCliente]);

  const loja = lojas.find((l) => String(l.id) === lojaId);
  const sugeridas = clientes.length === 1 ? notasDoPedido(order) : cliente.notas;
  const textoNotas = notas ?? sugeridas.join(' / ');
  const listaNotas = listaDeNotas(textoNotas);
  const pronto = montarEmailProrrogacao({
    apelido,
    cliente: nomeDoCliente,
    codigo: codigoDaNota || (loja?.codigo ?? ''),
    cnpj: loja?.cnpj ?? '',
    notas: listaNotas,
    dias: Number(dias),
    tipo: order.type,
    numero: order.number,
    unidade,
    hora: new Date().getHours(),
  });
  const assunto = editado.assunto ?? pronto.assunto;
  const corpo = editado.corpo ?? pronto.corpo;
  const falta = [lojas.length > 0 && !loja && 'a loja', !(Number(dias) > 0) && 'os dias', !listaNotas.length && 'a nota fiscal'].filter(Boolean).join(', ');

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`${assunto}\n\n${corpo}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  };

  // o link abre o Gmail no próprio clique; o registro corre depois e nunca o impede
  const registrar = () => {
    setAviso('');
    api
      .registrarProrrogacao({ etapa: 'pedido', tipo: order.type, numero: String(order.number), rota: order.route, cliente: apelido, notas: listaNotas, assunto })
      .then(() => aoMudar?.())
      .catch((e: unknown) => setAviso(`O Gmail abriu, mas não consegui registrar a prorrogação: ${e instanceof Error ? e.message : 'erro desconhecido'}`));
  };

  return (
    <dialog
      ref={dialogo}
      className="vendas-dialogo email-atraso"
      aria-labelledby="email-prorrogacao-titulo"
      onCancel={(event) => {
        event.preventDefault();
        onFechar();
      }}
    >
      <div className="email-carro">
        <h3 id="email-prorrogacao-titulo">
          Prorrogação · {order.type} {order.number} {order.route}
        </h3>
        <label>
          <span>Cliente</span>
          <select
            value={indice}
            onChange={(event) => {
              setIndice(Number(event.target.value));
              setNotas(null);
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
        {lojas.length > 0 && (
          <label>
            <span>Loja / CNPJ</span>
            <select
              value={lojaId}
              onChange={(event) => {
                setLojaId(event.target.value);
                localStorage.setItem(chaveLoja(nomeDoCliente), event.target.value);
                setEditado({});
              }}
            >
              <option value="">Escolha a loja</option>
              {lojas.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome} · {l.cnpj} ({l.codigo})
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>Dias de prorrogação</span>
          <input
            type="number"
            min={1}
            value={dias}
            onChange={(event) => {
              setDias(event.target.value);
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Notas fiscais</span>
          <input
            value={textoNotas}
            placeholder="Digite o número da nota"
            onChange={(event) => {
              setNotas(event.target.value);
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Unidade do pedido</span>
          <input
            value={unidade}
            onChange={(event) => {
              setUnidade(event.target.value);
              localStorage.setItem(CHAVE_UNIDADE, event.target.value);
              setEditado({});
            }}
          />
        </label>
        <label>
          <span>Para</span>
          <input
            value={para}
            onChange={(event) => {
              setPara(event.target.value);
              localStorage.setItem(CHAVE_PARA, event.target.value);
            }}
          />
        </label>
        {aviso && <p className="hint" role="status">{aviso}</p>}
        <label>
          <span>Assunto</span>
          <input value={assunto} onChange={(event) => setEditado((e) => ({ ...e, assunto: event.target.value }))} />
        </label>
        <label>
          <span>Mensagem</span>
          <textarea rows={9} value={corpo} onChange={(event) => setEditado((e) => ({ ...e, corpo: event.target.value }))} />
        </label>
        {falta && <p className="hint" role="status">Preencha {falta} para enviar.</p>}
        <div className="emissor-acoes">
          {!falta && (
            <a className="btn" href={linkGmail({ para, cc: '', assunto, corpo })} target="_blank" rel="noreferrer" onClick={registrar}>
              Abrir no Gmail
            </a>
          )}
          <button type="button" className="btn ghost" disabled={Boolean(falta)} onClick={() => void copiar()}>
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
