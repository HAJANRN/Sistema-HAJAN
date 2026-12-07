import { useState, type FormEvent } from 'react';
import { History, PencilLine, Send } from 'lucide-react';
import { patchOrderFields } from '../sync';
import type { Order } from '../types';
import { LIMITE_HISTORICO, lerHistorico } from './historicoTexto';

const LIMITE = LIMITE_HISTORICO;

/** Histórico do pedido: linha do tempo, anotação rápida e edição do texto completo. */
export function OrderHistory({ order }: { order: Order }) {
  const salvo = order.history ?? '';
  const registros = lerHistorico(salvo);
  const [nota, setNota] = useState('');
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState(salvo);

  const anotar = (event: FormEvent) => {
    event.preventDefault();
    const texto = nota.trim();
    if (!texto) return;
    const novo = [salvo.replace(/\s+$/, ''), texto].filter(Boolean).join('\n').slice(-LIMITE);
    void patchOrderFields(order, { history: novo });
    setNota('');
  };

  const abrirEdicao = () => {
    setRascunho(salvo);
    setEditando(true);
  };

  const salvarEdicao = () => {
    const texto = rascunho.replace(/\s+$/, '').slice(0, LIMITE);
    if (texto !== salvo) void patchOrderFields(order, { history: texto || null });
    setEditando(false);
  };

  return (
    <section className="historico" aria-labelledby={`historico-${order.id}`}>
      <header className="historico-topo">
        <h3 id={`historico-${order.id}`}>
          <History size={15} aria-hidden="true" />
          Histórico do pedido
          {registros.length > 0 && <span className="historico-conta">{registros.length}</span>}
        </h3>
        {!editando && (
          <button type="button" className="historico-editar" onClick={abrirEdicao}>
            <PencilLine size={13} aria-hidden="true" />
            Editar texto
          </button>
        )}
      </header>

      {editando ? (
        <div className="historico-edicao">
          <textarea
            className="historico-texto"
            rows={8}
            maxLength={LIMITE}
            value={rascunho}
            aria-label="Texto completo do histórico"
            autoFocus
            onChange={(event) => setRascunho(event.target.value)}
          />
          <p className="historico-dica">Linhas novas ou alteradas recebem data, hora e o seu nome ao salvar.</p>
          <div className="historico-acoes">
            <button type="button" className="historico-btn secundario" onClick={() => setEditando(false)}>
              Cancelar
            </button>
            <button type="button" className="historico-btn" onClick={salvarEdicao}>
              Salvar histórico
            </button>
          </div>
        </div>
      ) : (
        <>
          <form className="historico-nota" onSubmit={anotar}>
            <input
              type="text"
              value={nota}
              maxLength={2000}
              placeholder="Escreva uma anotação e tecle Enter…"
              aria-label="Nova anotação no histórico"
              onChange={(event) => setNota(event.target.value)}
            />
            <button type="submit" className="historico-btn" disabled={!nota.trim()} aria-label="Adicionar anotação">
              <Send size={14} aria-hidden="true" />
            </button>
          </form>

          {registros.length === 0 ? (
            <p className="historico-vazio">
              Nada registrado ainda. Anotações e mudanças nas entregas, placas e instrução aparecem aqui.
            </p>
          ) : (
            <ol className="historico-lista">
              {registros.map((r) => (
                <li key={r.chave} className={r.automatico ? 'auto' : 'manual'}>
                  <span className="historico-ponto" aria-hidden="true" />
                  <div className="historico-meta">
                    {r.data && (
                      <time>
                        {r.data} <strong>{r.hora}</strong>
                      </time>
                    )}
                    {r.autor && <span className="historico-autor">{r.autor}</span>}
                    {r.automatico && <span className="historico-tag">automático</span>}
                  </div>
                  <p>{r.texto}</p>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
