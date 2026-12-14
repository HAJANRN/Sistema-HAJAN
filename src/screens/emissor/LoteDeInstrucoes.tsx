import { useState } from 'react';
import { api } from '../../api';
import { montarParaLote, numerarLote } from '../../emissor/lote';
import type { BaseEmissor, InstrucaoMontadaJbs } from '../../emissor/tipos';
import { formatarNumero } from '../../emissor/formato';

interface Props {
  montadas: { chave: string; montado: InstrucaoMontadaJbs }[];
  base: BaseEmissor;
  /** Pedidos que acabaram de ser gravados. */
  onGerados: (feitos: { chave: string; numero: string }[]) => void;
}

interface Resultado {
  numero: string;
  serie: string;
  download?: string;
  avisos?: string[];
  erro?: string;
}

/** Resumo para gerar vários pedidos de uma vez: nada é gravado antes do botão de baixo. */
export function LoteDeInstrucoes({ montadas, base, onGerados }: Props) {
  const [aberto, setAberto] = useState(false);
  const [marcas, setMarcas] = useState<Record<string, boolean>>({});
  const [digitados, setDigitados] = useState<Record<string, string>>({});
  const [resultados, setResultados] = useState<Record<string, Resultado>>({});
  const [ocupado, setOcupado] = useState(false);

  if (!montadas.length) return null;

  const linhas = montadas.map(({ chave, montado }) => {
    const item = montarParaLote(montado, base);
    const resultado = resultados[chave];
    const podeGerar = !item.motivos.length && !resultado?.download;
    return { chave, montado, item, resultado, podeGerar, marcada: podeGerar && (marcas[chave] ?? item.marcado) };
  });
  const marcadas = linhas.filter((l) => l.marcada);
  const numeros = numerarLote(
    marcadas.map((l) => ({ chave: l.chave, serie: l.montado.categoria, sugerido: l.montado.numero })),
    Object.values(resultados).filter((r) => r.download),
    Object.fromEntries(marcadas.filter((l) => l.chave in digitados).map((l) => [l.chave, digitados[l.chave]])),
  );
  const escolhidos = marcadas.map((l) => numeros[l.chave]);
  const problema = escolhidos.some((n) => !/^\d{1,10}$/.test(n))
    ? 'Informe o número de todos os pedidos marcados.'
    : new Set(escolhidos.map(Number)).size !== escolhidos.length
      ? 'Há números repetidos entre os marcados.'
      : '';

  const gerar = async () => {
    if (ocupado || problema || !marcadas.length) return;
    setOcupado(true);
    const feitos: { chave: string; numero: string }[] = [];
    // um de cada vez: o servidor ocupa o número antes de aceitar o seguinte
    for (const { chave, item, montado } of marcadas) {
      const numero = numeros[chave];
      const serie = montado.categoria;
      try {
        const resposta = await api.emitirPedido({ ...item.payload, numero, semDuplicar: true });
        feitos.push({ chave, numero });
        setResultados((r) => ({ ...r, [chave]: { numero, serie, download: resposta.download, avisos: resposta.avisos } }));
      } catch (causa) {
        const erro = causa instanceof Error ? causa.message : 'não consegui gerar o pedido';
        setResultados((r) => ({ ...r, [chave]: { numero, serie, erro } }));
        // falhou: sai da seleção, para ninguém repetir sem olhar o motivo
        setMarcas((m) => ({ ...m, [chave]: false }));
      }
    }
    setOcupado(false);
    if (feitos.length) onGerados(feitos);
  };

  if (!aberto) {
    return (
      <div className="emissor-acoes">
        <button type="button" className="btn" onClick={() => setAberto(true)}>
          Gerar vários pedidos de uma vez ({linhas.filter((l) => l.podeGerar).length})
        </button>
        <span className="hint">Abre um resumo para conferir antes de gravar.</span>
      </div>
    );
  }

  return (
    <section className="jbs-instrucao jbs-lote">
      <header className="jbs-instrucao-topo">
        <strong>Resumo antes de gerar</strong>
        <span>Emissão de hoje, A/C Kassius, local Natal.</span>
      </header>
      <div className="jbs-tabela-wrap">
        <table className="pedidos-table jbs-tabela">
          <thead>
            <tr>
              <th>Gerar</th>
              <th>Nº</th>
              <th>Instrução</th>
              <th>Unidade</th>
              <th>Embarque → Entrega</th>
              <th>Clientes</th>
              <th className="num">Peso (kg)</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ chave, montado, item, resultado, podeGerar, marcada }) => (
              <tr key={chave}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Gerar a instrução ${montado.instrucao}`}
                    checked={marcada}
                    disabled={!podeGerar || ocupado}
                    onChange={(e) => setMarcas((m) => ({ ...m, [chave]: e.target.checked }))}
                  />
                </td>
                <td>
                  {marcada ? (
                    <input
                      className="jbs-lote-numero"
                      inputMode="numeric"
                      aria-label={`Número do pedido da instrução ${montado.instrucao}`}
                      value={numeros[chave]}
                      disabled={ocupado}
                      onChange={(e) => setDigitados((d) => ({ ...d, [chave]: e.target.value.replace(/\D/g, '') }))}
                    />
                  ) : (
                    (resultado?.download && resultado.numero) || '—'
                  )}
                </td>
                <td className="codigo">
                  {montado.instrucao} · {montado.instFilial}
                </td>
                <td>{montado.sigla}</td>
                <td>
                  {montado.data_embarque} → {montado.data_entrega}
                </td>
                <td>{item.clientes.join(', ') || '—'}</td>
                <td className="num">{formatarNumero(item.pesoKg, 0)}</td>
                <td className="jbs-lote-situacao">
                  {resultado?.download ? (
                    <>
                      Gerado ·{' '}
                      <a href={resultado.download} target="_blank" rel="noreferrer">
                        Abrir PDF
                      </a>
                      {resultado.avisos?.map((aviso) => (
                        <small key={aviso}>{aviso}</small>
                      ))}
                    </>
                  ) : resultado?.erro ? (
                    <span className="erro">{resultado.erro}</span>
                  ) : item.motivos.length ? (
                    <>
                      Abrir no formulário:
                      {item.motivos.map((motivo) => (
                        <small key={motivo}>{motivo}</small>
                      ))}
                    </>
                  ) : (
                    item.alerta || 'pronto'
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {problema && <p className="alert">{problema}</p>}
      <div className="emissor-acoes">
        <button type="button" className="btn" disabled={ocupado || !!problema || !marcadas.length} onClick={() => void gerar()}>
          {ocupado ? 'Gerando…' : `Gerar ${marcadas.length} ${marcadas.length === 1 ? 'pedido' : 'pedidos'}`}
        </button>
        <button type="button" className="btn ghost" disabled={ocupado} onClick={() => setAberto(false)}>
          Fechar
        </button>
      </div>
    </section>
  );
}
