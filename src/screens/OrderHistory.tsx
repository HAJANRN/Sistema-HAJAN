import { useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import { patchOrderFields } from '../sync';
import type { Order } from '../types';
import { LIMITE_HISTORICO, lerHistorico, quemAssina } from './historicoTexto';

const LIMITE = LIMITE_HISTORICO;

/** Histórico do pedido: linha do tempo, anotação rápida e edição do texto completo. */
export function OrderHistory({ order }: { order: Order }) {
  const salvo = order.history ?? '';
  const registros = lerHistorico(salvo);
  const [nota, setNota] = useState('');
  const [aberto, setAberto] = useState(false);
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
      <h3 id={`historico-${order.id}`}>
        <button type="button" className="recolhe" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>
          <span className="recolhe-titulo">
            Histórico
            {registros.length > 0 && <span className="historico-conta">{registros.length}</span>}
          </span>
          <span className="recolhe-resumo">{registros[0]?.texto}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </h3>

      {!aberto ? null : editando ? (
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
          <div className="historico-acoes">
            <button type="button" className="historico-btn secundario" onClick={() => setEditando(false)}>
              Cancelar
            </button>
            <button type="button" className="historico-btn" onClick={salvarEdicao}>
              Salvar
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
              placeholder="Adicionar nota"
              aria-label="Nova anotação no histórico"
              onChange={(event) => setNota(event.target.value)}
            />
            {nota.trim() && (
              <button type="submit" className="historico-enviar">
                Salvar ↵
              </button>
            )}
          </form>

          {salvo && (
            <button type="button" className="historico-editar" onClick={abrirEdicao}>
              Editar
            </button>
          )}

          {registros.length === 0 ? (
            <p className="historico-vazio">Sem registros.</p>
          ) : (
            <ol className="historico-lista">
              {registros.map((r) => (
                <li key={r.chave} className={r.automatico ? 'auto' : 'manual'}>
                  <time>{r.data ? `${r.data.slice(0, 5)} ${r.hora}` : ''}</time>
                  <span className="historico-autor">{quemAssina(r)}</span>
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
