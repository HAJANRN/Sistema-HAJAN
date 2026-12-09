import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { todayISO } from '../../utils';
import { dataBr, nomeTemperatura, type ProdutoDisponivel, type ProdutosDisponiveis } from '../../vendas/estoque';
import { montarMensagem, normalizarPreco, podarSelecao, type ItemMensagem } from '../../vendas/mensagem';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);
const precoBr = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SEM_ACENTO = /[̀-ͯ]/g;
const simples = (t: string) => t.normalize('NFD').replace(SEM_ACENTO, '').toLowerCase();
const MAX_RESULTADOS = 8;
const AVISO_COPIADA_MS = 2600;

interface Props {
  data: string;
  temperatura: string;
  datas: string[];
  temperaturas: string[];
  aoEscolher: (campo: 'data' | 'temperatura', valor: string) => void;
}

/** Painel "Montar mensagem": produtos + unidades + preço da semana → mensagem pronta para o WhatsApp. */
export function MontarMensagem({ data, temperatura, datas, temperaturas, aoEscolher }: Props) {
  const [dados, setDados] = useState<ProdutosDisponiveis | null | undefined>(undefined);
  const [itens, setItens] = useState<ItemMensagem[]>([]);
  const [busca, setBusca] = useState('');
  const [copiada, setCopiada] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const resposta = await api.estoqueDisponivel({ data, temperatura });
      const produtos = 'vazio' in resposta ? null : resposta;
      setDados(produtos);
      // trocar data/tipo: tira unidades e produtos que deixaram de ter estoque
      if (produtos) setItens((atuais) => podarSelecao(atuais, produtos.produtos));
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar os produtos'));
    }
  }, [data, temperatura]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    if (!copiada) return undefined;
    const t = window.setTimeout(() => setCopiada(false), AVISO_COPIADA_MS);
    return () => window.clearTimeout(t);
  }, [copiada]);

  const produtos = dados?.produtos ?? [];
  const porCodigo = useMemo(() => new Map(produtos.map((p) => [p.codigo, p])), [produtos]);
  const escolhidos = new Set(itens.map((i) => i.codigo));
  const resultados = useMemo(() => {
    const termo = simples(busca.trim());
    if (!termo) return [];
    return produtos
      .filter((p) => !escolhidos.has(p.codigo) && (simples(p.descricao).includes(termo) || p.codigo.includes(termo)))
      .slice(0, MAX_RESULTADOS);
  }, [busca, produtos, itens]); // eslint-disable-line react-hooks/exhaustive-deps

  const adicionar = (p: ProdutoDisponivel) => {
    setItens((atuais) => [
      ...atuais,
      { codigo: p.codigo, descricao: p.descricao, unidades: [...p.unidades], preco: p.preco === null ? '' : precoBr(p.preco) },
    ]);
    setBusca('');
  };
  const alterar = (codigo: string, mudanca: Partial<ItemMensagem>) =>
    setItens((atuais) => atuais.map((i) => (i.codigo === codigo ? { ...i, ...mudanca } : i)));
  const alternarUnidade = (item: ItemMensagem, unidade: string) =>
    alterar(item.codigo, {
      unidades: item.unidades.includes(unidade) ? item.unidades.filter((u) => u !== unidade) : [...item.unidades, unidade],
    });

  const texto = montarMensagem(itens, data);
  const semPreco = itens.filter((i) => i.unidades.length > 0 && normalizarPreco(i.preco) === null);
  const semUnidade = itens.filter((i) => i.unidades.length === 0);
  const vencida = Boolean(dados?.validaAte && dados.validaAte < todayISO());

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiada(true);
      setAviso(null);
    } catch {
      setAviso('Não consegui copiar. Selecione o texto da mensagem e copie à mão.');
    }
  };

  const enviarTabela = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setEnviando(true);
    try {
      const r = await api.estoquePrecosEnviar(arquivo);
      setAviso(`Tabela recebida: ${r.itens} produtos com preço (${r.vigencia || 'sem vigência'}).`);
      await carregar();
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui enviar a tabela de preços'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="msg-painel">
      <div className="msg-filtros">
        <label>
          <span>Data da disponibilidade</span>
          <select value={data} onChange={(e) => aoEscolher('data', e.target.value)}>
            {datas.map((d) => (
              <option key={d} value={d}>
                {dataBr(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={temperatura} onChange={(e) => aoEscolher('temperatura', e.target.value)}>
            {temperaturas.map((t) => (
              <option key={t} value={t}>
                {nomeTemperatura(t)}
              </option>
            ))}
          </select>
        </label>
        <span className="msg-tabela">
          {dados?.vigencia ? (
            <span className={vencida ? 'msg-vigencia vencida' : 'msg-vigencia'}>
              Preços: {dados.vigencia.replace(/^vig[eê]ncia:?\s*/i, '')}
              {vencida ? ' — tabela antiga, confira os preços' : ''}
            </span>
          ) : (
            <span className="msg-vigencia vencida">Sem tabela de preços: digite os preços</span>
          )}
          <label className="btn ghost small">
            {enviando ? 'Enviando…' : 'Enviar tabela'}
            <input
              type="file"
              accept=".xlsx,.xlsm"
              hidden
              disabled={enviando}
              onChange={(e) => {
                void enviarTabela(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </span>
      </div>
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {dados === null && <p className="hint">Nenhuma planilha de estoque recebida ainda.</p>}
      {dados && (
        <div className="msg-grade">
          <section className="msg-montar" aria-label="Montar a mensagem">
            <label className="msg-busca">
              <span>Adicionar produto</span>
              <input
                type="search"
                placeholder="Digite parte do nome ou o código"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                autoComplete="off"
              />
            </label>
            {busca.trim() && (
              <ul className="msg-resultados" aria-label="Produtos encontrados">
                {resultados.map((p) => (
                  <li key={p.codigo}>
                    <button type="button" onClick={() => adicionar(p)}>
                      <span className="msg-res-nome">{p.descricao}</span>
                      <span className="msg-res-meta">
                        {p.unidades.length} {p.unidades.length === 1 ? 'unidade' : 'unidades'}
                        {p.preco === null ? ' · sem preço' : ` · R$ ${precoBr(p.preco)}`}
                      </span>
                    </button>
                  </li>
                ))}
                {!resultados.length && <li className="msg-vazio">Nenhum produto com estoque encontrado.</li>}
              </ul>
            )}
            {!itens.length && !busca.trim() && (
              <p className="msg-dica">
                {produtos.length} produtos com estoque em {dataBr(data)}. Busque um para começar a mensagem.
              </p>
            )}
            <ul className="msg-itens">
              {itens.map((item) => {
                const produto = porCodigo.get(item.codigo);
                const todas = produto?.unidades ?? [];
                return (
                  <li key={item.codigo} className="msg-item">
                    <div className="msg-item-topo">
                      <strong>{item.descricao}</strong>
                      <button type="button" className="msg-remover" onClick={() => setItens((a) => a.filter((i) => i.codigo !== item.codigo))} aria-label={`Tirar ${item.descricao}`}>
                        Tirar
                      </button>
                    </div>
                    <div className="msg-unidades" role="group" aria-label={`Unidades de ${item.descricao}`}>
                      {todas.map((u) => (
                        <button
                          key={u}
                          type="button"
                          className={item.unidades.includes(u) ? 'msg-chip ligado' : 'msg-chip'}
                          aria-pressed={item.unidades.includes(u)}
                          onClick={() => alternarUnidade(item, u)}
                        >
                          {u}
                        </button>
                      ))}
                      <button type="button" className="msg-atalho" onClick={() => alterar(item.codigo, { unidades: item.unidades.length === todas.length ? [] : [...todas] })}>
                        {item.unidades.length === todas.length ? 'Limpar' : 'Todas'}
                      </button>
                    </div>
                    <label className="msg-preco">
                      <span>Preço</span>
                      <span className="msg-preco-campo">
                        <span aria-hidden="true">R$</span>
                        <input
                          inputMode="decimal"
                          value={item.preco}
                          placeholder="0,00"
                          onChange={(e) => alterar(item.codigo, { preco: e.target.value })}
                        />
                        <span aria-hidden="true">/kg</span>
                      </span>
                      <small>
                        {produto?.preco == null
                          ? 'Não está na tabela da semana: digite o preço.'
                          : produto.regua == null
                            ? 'Preço da tabela da semana.'
                            : `Preço da tabela da semana · mínimo ${precoBr(produto.regua)}`}
                      </small>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="msg-previa" aria-label="Mensagem">
            <h4>Mensagem</h4>
            <div className="msg-fundo">
              {texto ? (
                <pre className="msg-balao" tabIndex={0}>
                  {texto}
                </pre>
              ) : (
                <p className="msg-vazia">A mensagem aparece aqui conforme você adiciona produtos.</p>
              )}
            </div>
            {semPreco.length > 0 && (
              <p className="msg-alerta">
                Sem preço: {semPreco.map((i) => i.descricao).join(', ')}. Esses produtos saem sem valor.
              </p>
            )}
            {semUnidade.length > 0 && (
              <p className="msg-alerta">Sem unidade marcada (não entram): {semUnidade.map((i) => i.descricao).join(', ')}.</p>
            )}
            {aviso && <p className="hint">{aviso}</p>}
            <button type="button" className="btn msg-copiar" disabled={!texto} onClick={() => void copiar()}>
              {copiada ? 'Mensagem copiada' : 'Copiar para WhatsApp'}
            </button>
            <span className="msg-status" role="status" aria-live="polite">
              {copiada ? 'Mensagem copiada. É só colar na conversa.' : ''}
            </span>
          </section>
        </div>
      )}
    </div>
  );
}
