import { useCallback, useEffect, useState } from 'react';
import { abatimentosApi } from '../../abatimentos/api';
import { dataBr, dinheiro } from '../../abatimentos/regras';
import { organizar } from '../../abatimentos/situacao';
import type { Painel } from '../../abatimentos/tipos';
import { CabecalhoAba } from '../anomalias/CabecalhoAba';
import { avisarPendencias } from '../anomalias/pendencias';
import { PedidoAbatimento } from './PedidoAbatimento';
import { Feitos } from './Feitos';
import { Pedidos } from './Pedidos';
import { Planilhas } from './Planilhas';
import '../../abatimentos.css';

type Aba = 'pedir' | 'aguardando' | 'nao' | 'feitos';
/** Com mais clientes que isto, a busca ajuda mais do que atrapalha. */
const CLIENTES_SEM_BUSCA = 8;
const semAcento = (texto: string) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function AbatimentosScreen() {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState('');
  const [aba, setAba] = useState<Aba>('pedir');
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState('');

  const carregar = useCallback(async () => {
    try {
      setPainel(await abatimentosApi.painel());
      setErro('');
      avisarPendencias();
    } catch (causa) {
      setErro(causa instanceof Error && causa.message ? causa.message : 'Não consegui carregar. Atualize a página.');
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!painel) {
    return (
      <section className="vendas-screen abat">
        {erro ? (
          <p className="session-error" role="alert">
            {erro}
          </p>
        ) : (
          <p className="hint">Carregando…</p>
        )}
      </section>
    );
  }

  const { paraPedir, aindaNao } = organizar(painel.grupos);
  const aguardando = painel.pedidos.filter((p) => p.situacao === 'pedido' || p.situacao === 'conferir').length;
  const podePedir = paraPedir.reduce((soma, p) => soma + p.total, 0);
  const procura = semAcento(busca.trim());
  const doNome = (nome: string) => semAcento(nome).includes(procura);
  const abas: [Aba, string, number][] = [
    ['pedir', 'Para pedir agora', paraPedir.length],
    ['aguardando', 'Aguardando', aguardando],
    ['nao', 'Ainda não dá', aindaNao.length + painel.devolucoes.length],
    ['feitos', 'Feitos', painel.pedidos.filter((p) => p.situacao !== 'cancelado').length],
  ];
  const clientes = aba === 'pedir' ? paraPedir.length : aindaNao.length;

  return (
    <section className="vendas-screen abat">
      <CabecalhoAba titulo={podePedir ? `Você pode descontar ${dinheiro(podePedir)} dos boletos` : 'Nenhum desconto para pedir agora'} />
      <Planilhas importadas={painel.importadas} onEnviada={carregar} />

      {erro && (
        <p className="session-error" role="alert">
          {erro}
        </p>
      )}
      {feito && (
        <div className="abat-feito" role="status">
          {feito}
          <button type="button" className="link" onClick={() => setFeito('')}>
            Ok
          </button>
        </div>
      )}

      <div className="segmented abat-abas" role="group" aria-label="O que mostrar">
        {abas.map(([id, nome, quantos]) => (
          <button key={id} type="button" className={aba === id ? 'active' : ''} aria-pressed={aba === id} onClick={() => setAba(id)}>
            {nome}
            <span>{quantos}</span>
          </button>
        ))}
      </div>

      {(aba === 'pedir' || aba === 'nao') && clientes > CLIENTES_SEM_BUSCA && (
        <label className="abat-campo">
          <span>Procurar cliente</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
      )}

      {aba === 'pedir' && (
        <>
          {!paraPedir.length && <section className="empty"><h3>Nenhum crédito cabe em um boleto a vencer</h3></section>}
          <ul className="abat-lista">
            {paraPedir
              .filter((p) => doNome(p.grupo.nome))
              .map(({ grupo, total, titulo }) => (
                <li key={grupo.grupo} className="card">
                  <div className="abat-topo">
                    <span>
                      {grupo.nome}
                      <small>Sai do boleto que vence em {dataBr(titulo.vencimento)}</small>
                    </span>
                    <strong>{dinheiro(total)}</strong>
                  </div>
                  {aberto === grupo.grupo ? (
                    <PedidoAbatimento
                      grupo={grupo}
                      onFechar={() => setAberto(null)}
                      onFeito={(texto) => {
                        setFeito(texto);
                        setAberto(null);
                        void carregar();
                      }}
                    />
                  ) : (
                    <button type="button" className="btn abat-pedir" onClick={() => setAberto(grupo.grupo)}>
                      Pedir desconto
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </>
      )}

      {aba === 'aguardando' && (
        <Pedidos pedidos={painel.pedidos.filter((p) => p.situacao === 'pedido' || p.situacao === 'conferir')} onMudou={carregar} onErro={setErro} />
      )}
      {aba === 'feitos' && <Feitos pedidos={painel.pedidos} onMudou={carregar} onErro={setErro} />}

      {aba === 'nao' && (
        <>
          <ul className="abat-lista">
            {aindaNao
              .filter((n) => doNome(n.grupo.nome))
              .map(({ grupo, valor, motivo }) => (
                <li key={grupo.grupo} className="card">
                  <div className="abat-topo">
                    <span>
                      {grupo.nome}
                      <small>{motivo}</small>
                    </span>
                    <strong>{dinheiro(valor)}</strong>
                  </div>
                </li>
              ))}
          </ul>
          {painel.devolucoes.length > 0 && (
            <details className="card abat-paradas">
              <summary>Devoluções paradas na JBS ({painel.devolucoes.length})</summary>
              <ul className="abat-lista">
                {painel.devolucoes.map((d) => (
                  <li key={`${d.nfd}-${d.nfOrigem}`} className="abat-topo">
                    <span>
                      {d.cliente}
                      <small>
                        {d.situacao} · nota de devolução {d.nfd} · há {d.dias} dia{d.dias === 1 ? '' : 's'}
                      </small>
                    </span>
                    <strong>{dinheiro(d.valor)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
