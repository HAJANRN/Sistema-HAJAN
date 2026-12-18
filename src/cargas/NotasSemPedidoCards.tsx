import { useEffect, useState } from 'react';
import { api, type CargaSemPedido } from '../api';
import { textoDaCargaSemPedido } from '../emissor/solicitacao';

const DIAS = 30;
const CHAVE_ASSINATURA = 'hajan.assinatura-instrucoes'; // a mesma do e-mail de instruções da Caixaria

export const chaveDaCarga = (c: CargaSemPedido) => (c.instFilial ? `inst:${c.instFilial}` : `nota:${c.notas[0].chave}`);

const dataBr = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');
const dinheiro = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Notas que chegaram sem pedido HAJAN: um card por carga, com o e-mail que pede a instrução fechada. */
export function NotasSemPedidoCards({ abrirChave, aoFechar }: { abrirChave: string | null; aoFechar: () => void }) {
  const [cargas, setCargas] = useState<CargaSemPedido[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [assinatura, setAssinatura] = useState(() => localStorage.getItem(CHAVE_ASSINATURA) ?? '');
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    const controle = new AbortController();
    api
      .notasSemPedido(DIAS, controle.signal)
      .then(setCargas)
      .catch(() => setCargas([])); // sem acesso ou fora do ar: a tela de Cargas segue sem os cards
    return () => controle.abort();
  }, [abrirChave]);

  useEffect(() => {
    if (abrirChave) setAberta(abrirChave);
  }, [abrirChave]);

  const carga = cargas.find((c) => chaveDaCarga(c) === aberta);
  const texto = carga ? textoDaCargaSemPedido(carga, { hora: new Date().getHours(), assinatura }) : '';
  const fechar = () => {
    setAberta(null);
    setAviso('');
    aoFechar();
  };

  if (!cargas.length) return null;
  return (
    <section className="nsp" aria-label="Notas sem pedido">
      <h2>Notas sem pedido ({cargas.length})</h2>
      {carga && (
        <div className="nsp-email">
          <strong>Pedir instrução fechada{carga.instFilial ? `: Inst. Filial ${carga.instFilial}` : ''}</strong>
          <label>
            Sua assinatura
            <input
              value={assinatura}
              onChange={(e) => {
                setAssinatura(e.target.value);
                localStorage.setItem(CHAVE_ASSINATURA, e.target.value);
              }}
            />
          </label>
          <textarea readOnly rows={9} value={texto} />
          <div className="nsp-botoes">
            <button
              type="button"
              className="btn"
              onClick={() =>
                void navigator.clipboard.writeText(texto).then(
                  () => setAviso('Texto copiado.'),
                  () => setAviso('O navegador não deixou copiar: selecione o texto e copie.'),
                )
              }
            >
              Copiar
            </button>
            <a
              className="btn ghost"
              target="_blank"
              rel="noreferrer"
              href={`https://mail.google.com/mail/?view=cm&su=${encodeURIComponent('Instrução fechada')}&body=${encodeURIComponent(texto)}`}
            >
              Abrir no Gmail
            </a>
            <button type="button" className="btn ghost" onClick={fechar}>
              Fechar
            </button>
            {aviso && <span role="status">{aviso}</span>}
          </div>
        </div>
      )}
      <div className="nsp-cards">
        {cargas.map((c) => (
          <article key={chaveDaCarga(c)} className="nsp-card">
            <header>
              <strong>{c.instFilial ? `Inst. Filial ${c.instFilial}` : 'Sem Inst. Filial'}</strong>
              <span>{dataBr(c.data)}</span>
            </header>
            <p>{c.clientes.join(', ') || 'Cliente não informado'}</p>
            <p>
              NF {c.notas.map((n) => n.numero).join(', ')} · {Math.round(c.kg).toLocaleString('pt-BR')} kg · {dinheiro(c.valor)}
            </p>
            <button type="button" className="btn small" onClick={() => setAberta(chaveDaCarga(c))}>
              Pedir instrução fechada
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
