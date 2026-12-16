import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Upload } from 'lucide-react';
import { abatimentosApi } from '../../abatimentos/api';
import { dataBr, dinheiro } from '../../abatimentos/regras';
import type { Painel, Pedido, TipoPlanilha } from '../../abatimentos/tipos';
import { baixarArquivo } from '../../navegador';
import { PedidoAbatimento } from './PedidoAbatimento';
import '../../abatimentos.css';

const PLANILHAS: { tipo: TipoPlanilha; rotulo: string }[] = [
  { tipo: 'ra', rotulo: 'RA e XML sem processo' },
  { tipo: 'ap', rotulo: 'AP´s disponíveis' },
  { tipo: 'titulos', rotulo: 'Posição de títulos' },
];
const SITUACOES: Record<Pedido['situacao'], string> = { pedido: 'Pedido', entrou: 'Entrou no boleto', conferir: 'Conferir', cancelado: 'Cancelado' };
const mensagem = (erro: unknown, padrao: string) => (erro instanceof Error && erro.message ? erro.message : padrao);
const quando = (iso: string | null) => (iso ? `enviada em ${new Date(iso).toLocaleDateString('pt-BR')}` : 'ainda não enviada');

export function AbatimentosScreen() {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [erro, setErro] = useState('');
  const [envios, setEnvios] = useState<Partial<Record<TipoPlanilha, string>>>({});
  const [aberto, setAberto] = useState<string | null>(null);
  // a ordem dos grupos não muda enquanto a tela está aberta: registrar um pedido não tira o grupo do lugar
  const ordem = useRef<string[]>([]);

  const carregar = useCallback(async () => {
    try {
      const dados = await abatimentosApi.painel();
      const novos = dados.grupos.map((g) => g.grupo).filter((g) => !ordem.current.includes(g));
      ordem.current = [...ordem.current, ...novos];
      setPainel({ ...dados, grupos: [...dados.grupos].sort((a, b) => ordem.current.indexOf(a.grupo) - ordem.current.indexOf(b.grupo)) });
      setErro('');
    } catch (causa) {
      setErro(mensagem(causa, 'Não consegui carregar os abatimentos.'));
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const enviar = async (tipo: TipoPlanilha, arquivo: File) => {
    setEnvios((e) => ({ ...e, [tipo]: 'Enviando…' }));
    try {
      const { total } = await abatimentosApi.enviarPlanilha(tipo, arquivo);
      ordem.current = [];
      await carregar();
      setEnvios((e) => ({ ...e, [tipo]: `${total} linha${total === 1 ? '' : 's'} da HAJAN.` }));
    } catch (causa) {
      setEnvios((e) => ({ ...e, [tipo]: mensagem(causa, 'Não consegui importar.') }));
    }
  };

  const agir = async (acao: () => Promise<unknown>) => {
    try {
      await acao();
      await carregar();
    } catch (causa) {
      setErro(mensagem(causa, 'Não consegui atualizar o pedido.'));
    }
  };

  const baixar = (p: Pedido) =>
    agir(async () => {
      const assinatura = localStorage.getItem('abatimento-assinatura') ?? '';
      const { blob, nome } = await abatimentosApi.formulario({ titulo: p.titulo, aps: p.aps.map((a) => a.titulo), solicitante: assinatura.split('\n')[0] });
      baixarArquivo(blob, nome);
    });

  const grupos = painel?.grupos ?? [];
  const disponivel = grupos.reduce((soma, g) => soma + g.disponivel, 0);
  const semAssinatura = grupos.reduce((soma, g) => soma + g.semAssinatura, 0);
  const porSituacao = [...new Set((painel?.devolucoes ?? []).map((d) => d.situacao))];

  return (
    <section className="vendas-screen abat">
      <div className="card abat-envios">
        {PLANILHAS.map(({ tipo, rotulo }) => (
          <div key={tipo} className="abat-envio">
            <label className="btn ghost">
              <Upload size={15} aria-hidden="true" />
              {rotulo}
              <input
                type="file"
                accept=".xlsx"
                className="abat-arquivo"
                aria-label={`Enviar planilha ${rotulo}`}
                onChange={(e) => {
                  const arquivo = e.target.files?.[0];
                  e.target.value = '';
                  if (arquivo) void enviar(tipo, arquivo);
                }}
              />
            </label>
            <small role="status">{envios[tipo] ?? quando(painel?.importadas[tipo] ?? null)}</small>
          </div>
        ))}
      </div>

      {erro && (
        <p className="session-error" role="alert">
          {erro}
        </p>
      )}
      {!painel && !erro && <p className="hint">Carregando…</p>}

      {painel && (
        <>
          <dl className="card abat-resumo">
            <div>
              <dt>Disponível para abater</dt>
              <dd>{dinheiro(disponivel)}</dd>
            </div>
            <div>
              <dt>AP´s sem assinatura</dt>
              <dd>{dinheiro(semAssinatura)}</dd>
            </div>
            <div>
              <dt>Devoluções paradas</dt>
              <dd>{painel.devolucoes.length}</dd>
            </div>
          </dl>

          {!grupos.length && <p className="hint">Envie as planilhas de AP´s e de posição de títulos para ver o que dá para abater.</p>}
          <ul className="abat-grupos">
            {grupos.map((g) => (
              <li key={g.grupo} className="card">
                <button type="button" className="abat-grupo" aria-expanded={aberto === g.grupo} onClick={() => setAberto(aberto === g.grupo ? null : g.grupo)}>
                  <span>
                    {g.nome}
                    <small>
                      {g.aps.length} AP{g.aps.length === 1 ? '' : '´s'} ·{' '}
                      {g.titulos.length ? `${g.titulos.length} boleto${g.titulos.length === 1 ? '' : 's'} a vencer` : 'sem boleto a vencer'}
                      {g.semAssinatura > 0 && ` · ${dinheiro(g.semAssinatura)} sem assinatura`}
                    </small>
                  </span>
                  <strong>{dinheiro(g.disponivel)}</strong>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {aberto === g.grupo && <PedidoAbatimento grupo={g} onMudou={() => void carregar()} />}
              </li>
            ))}
          </ul>

          {painel.pedidos.length > 0 && (
            <div className="card abat-bloco">
              <h3>Pedidos</h3>
              <ul>
                {painel.pedidos.map((p) => (
                  <li key={p.id} className="abat-linha">
                    <span>
                      {p.cliente.nome}
                      <small>
                        NF {p.nf} · vence {dataBr(p.vencimento)} · {dinheiro(p.total)} · pedido em {new Date(p.criadoEm).toLocaleDateString('pt-BR')} por {p.por}
                      </small>
                    </span>
                    <span className={`abat-selo ${p.situacao}`}>{SITUACOES[p.situacao]}</span>
                    {p.situacao !== 'cancelado' && (
                      <span className="abat-acoes">
                        <button type="button" className="link" onClick={() => void baixar(p)}>
                          Formulário
                        </button>
                        {p.situacao !== 'entrou' && (
                          <button type="button" className="link" onClick={() => void agir(() => abatimentosApi.marcarEntrou(p.id))}>
                            Entrou no boleto
                          </button>
                        )}
                        <button type="button" className="link" onClick={() => void agir(() => abatimentosApi.cancelarPedido(p.id))}>
                          Cancelar
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {porSituacao.map((situacao) => {
            const linhas = painel.devolucoes.filter((d) => d.situacao === situacao);
            return (
              <details key={situacao} className="card abat-bloco">
                <summary>
                  {situacao}: {linhas.length} · {dinheiro(linhas.reduce((soma, d) => soma + d.valor, 0))}
                </summary>
                <ul>
                  {linhas.map((d) => (
                    <li key={`${d.nfd}-${d.nfOrigem}`} className="abat-linha">
                      <span>
                        {d.cliente}
                        <small>
                          NFD {d.nfd} · nota {d.nfOrigem} · {d.dias} dia{d.dias === 1 ? '' : 's'}
                          {d.ra && ` · RA ${d.ra}`}
                        </small>
                      </span>
                      <strong>{dinheiro(d.valor)}</strong>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
        </>
      )}
    </section>
  );
}
