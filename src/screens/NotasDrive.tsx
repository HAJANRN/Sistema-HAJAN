import { useEffect, useState } from 'react';
import { FileCode2, FileText, RefreshCw } from 'lucide-react';
import { api, type NotaDrive } from '../api';
import type { Order } from '../types';
import { fmtKg, fmtMoney } from '../utils';

/** Mesmo casamento do servidor: número sem zeros à esquerda + série ("107096-1"). */
export function casamentoDaNota(numero: string, serie: string | null | undefined): string | null {
  const n = Number(String(numero ?? '').replace(/\D/g, ''));
  if (!n) return null;
  const s = serie == null || String(serie).trim() === '' ? null : Number(String(serie).replace(/\D/g, ''));
  return s == null || Number.isNaN(s) ? `${n}` : `${n}-${s}`;
}

const fmtEmissao = (iso: string | null) => {
  if (!iso) return null;
  const data = new Date(iso);
  return Number.isNaN(data.getTime())
    ? null
    : data.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
};

/**
 * Notas fiscais do pedido que estão na pasta do Google Drive: casadas pelas NFs do faturamento
 * (número + série) e pela Inst. Filial do pedido. Some quando o Drive não está configurado.
 */
export function NotasDrive({ order }: { order: Order }) {
  const [estado, setEstado] = useState<{ configurado: boolean; notas: NotaDrive[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);

  const casamentos = (order.billing?.invoices ?? [])
    .map((invoice) => casamentoDaNota(invoice.number, invoice.series))
    .filter((valor): valor is string => Boolean(valor));
  const instFiliais = [order.branchInstruction, order.billing?.instructionCode]
    .map((valor) => String(valor ?? '').replace(/\D/g, ''))
    .filter((valor) => valor.length >= 4);
  const chave = `${casamentos.join(',')}|${instFiliais.join(',')}`;

  useEffect(() => {
    if (!casamentos.length && !instFiliais.length) {
      setEstado({ configurado: true, notas: [] });
      return;
    }
    const controle = new AbortController();
    setErro(null);
    api
      .notasDoPedido(casamentos, instFiliais, controle.signal)
      .then((resposta) => {
        if (!controle.signal.aborted) setEstado(resposta);
      })
      .catch((cause) => {
        if (!controle.signal.aborted) setErro(cause instanceof Error ? cause.message : 'falha ao buscar as notas');
      });
    return () => controle.abort();
    // a chave resume as listas: refaz a busca só quando as NFs/instruções do pedido mudam
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, tentativa]);

  if (estado && !estado.configurado) return null;

  return (
    <section className="notas-drive">
      <header className="notas-drive-head">
        <div>
          <span className="eyebrow">Notas fiscais · Drive</span>
          <strong>
            {estado ? `${estado.notas.length} nota${estado.notas.length === 1 ? '' : 's'} encontrada${estado.notas.length === 1 ? '' : 's'}` : 'Procurando notas…'}
          </strong>
        </div>
        <button type="button" className="btn ghost small" onClick={() => setTentativa((n) => n + 1)} title="Procurar de novo">
          <RefreshCw size={14} aria-hidden="true" />
          Atualizar
        </button>
      </header>
      {erro && <p className="alert">{erro}</p>}
      {estado && estado.notas.length === 0 && !erro && (
        <p className="hint">
          Nenhuma nota deste pedido na pasta do Drive ainda
          {instFiliais.length ? ` (Inst. Filial ${instFiliais.join(', ')})` : ''}.
        </p>
      )}
      {estado && estado.notas.length > 0 && (
        <ul className="notas-drive-lista">
          {estado.notas.map((nota) => (
            <li key={nota.chave} className={nota.situacao === 'cancelada' ? 'cancelada' : ''}>
              <div className="notas-drive-num">
                <strong>NF {nota.numero}</strong>
                <span>série {nota.serie}</span>
                {nota.situacao === 'cancelada' && <em className="flag recusa">cancelada</em>}
              </div>
              <div className="notas-drive-info">
                <span className="notas-drive-dest">{nota.destinatario ?? 'Destinatário não lido (só DANFE)'}</span>
                <span className="notas-drive-meta">
                  {[
                    nota.cidade ? `${nota.cidade}${nota.uf ? `/${nota.uf}` : ''}` : null,
                    fmtEmissao(nota.emissao),
                    nota.valor != null ? fmtMoney(nota.valor) : null,
                    nota.pesoLiquido != null ? fmtKg(nota.pesoLiquido) : null,
                    nota.placa ? `placa ${nota.placa}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <div className="notas-drive-acoes">
                {nota.temPdf && (
                  <a className="btn ghost small" href={`/api/notas/${nota.chave}/pdf`} target="_blank" rel="noreferrer">
                    <FileText size={14} aria-hidden="true" />
                    DANFE
                  </a>
                )}
                {nota.temXml && (
                  <a className="btn ghost small" href={`/api/notas/${nota.chave}/xml`}>
                    <FileCode2 size={14} aria-hidden="true" />
                    XML
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
