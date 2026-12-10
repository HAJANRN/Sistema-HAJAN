import { useEffect, useState } from 'react';
import { dataBr, kgBr, type ProdutosDisponiveis } from '../../vendas/estoque';
import { montarMensagem, normalizarPreco, type ItemMensagem } from '../../vendas/mensagem';
import { todayISO } from '../../utils';

const precoBr = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const AVISO_COPIADA_MS = 2600;

interface Props {
  dados: ProdutosDisponiveis;
  itens: ItemMensagem[];
  aoMudar: (itens: ItemMensagem[]) => void;
}

/** Painel "Mensagem": prévia ao vivo no balão do WhatsApp, ajuste de unidades e preço de cada produto, e o botão de copiar. */
export function MontarMensagem({ dados, itens, aoMudar }: Props) {
  const [comQuantidade, setComQuantidade] = useState(true);
  const [copiada, setCopiada] = useState(false);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    if (!copiada) return undefined;
    const t = window.setTimeout(() => setCopiada(false), AVISO_COPIADA_MS);
    return () => window.clearTimeout(t);
  }, [copiada]);

  const porCodigo = new Map(dados.produtos.map((p) => [p.codigo, p]));
  const alterar = (codigo: string, mudanca: Partial<ItemMensagem>) =>
    aoMudar(itens.map((i) => (i.codigo === codigo ? { ...i, ...mudanca } : i)));
  const alternarUnidade = (item: ItemMensagem, unidade: string) =>
    alterar(item.codigo, {
      unidades: item.unidades.includes(unidade) ? item.unidades.filter((u) => u !== unidade) : [...item.unidades, unidade],
    });

  const texto = montarMensagem(itens, dados.data, { comQuantidade });
  const semPreco = itens.filter((i) => i.unidades.length > 0 && normalizarPreco(i.preco) === null);
  const semUnidade = itens.filter((i) => i.unidades.length === 0);
  const vencida = Boolean(dados.validaAte && dados.validaAte < todayISO());

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiada(true);
      setFalhou(false);
    } catch {
      setFalhou(true);
    }
  };

  return (
    <aside className="msg-previa" aria-label="Mensagem" id="mensagem-estoque">
      <div className="msg-topo">
        <h4>Mensagem</h4>
        <span className="msg-contagem">
          {itens.length} {itens.length === 1 ? 'produto' : 'produtos'} · {dataBr(dados.data)}
        </span>
      </div>
      <div className="msg-fundo">
        {texto ? (
          <pre className="msg-balao" tabIndex={0}>
            {texto}
          </pre>
        ) : (
          <p className="msg-vazia">Marque produtos na tabela e a mensagem aparece aqui.</p>
        )}
      </div>
      <label className="msg-opcao">
        <input type="checkbox" checked={comQuantidade} onChange={(e) => setComQuantidade(e.target.checked)} />
        <span>Mostrar a quantidade (kg) de cada unidade</span>
      </label>
      {semPreco.length > 0 && <p className="msg-alerta">Sem preço (saem sem valor): {semPreco.map((i) => i.descricao).join(', ')}.</p>}
      {semUnidade.length > 0 && <p className="msg-alerta">Sem unidade marcada (não entram): {semUnidade.map((i) => i.descricao).join(', ')}.</p>}
      {falhou && <p className="msg-alerta">Não consegui copiar. Selecione o texto da mensagem e copie à mão.</p>}
      <button type="button" className="btn msg-copiar" disabled={!texto} onClick={() => void copiar()}>
        {copiada ? 'Mensagem copiada' : 'Copiar para WhatsApp'}
      </button>
      <span className="msg-status" role="status" aria-live="polite">
        {copiada ? 'É só colar na conversa do cliente.' : ''}
      </span>

      {itens.length > 0 && (
        <div className="msg-ajustes">
          <p className="msg-vigencia-linha">
            {dados.vigencia ? (
              <span className={vencida ? 'msg-vigencia vencida' : 'msg-vigencia'}>
                Preços: {dados.vigencia.replace(/^vig[eê]ncia:?\s*/i, '')}
                {vencida ? ' — tabela antiga, confira' : ''}
              </span>
            ) : (
              <span className="msg-vigencia vencida">Sem tabela de preços: digite os preços</span>
            )}
          </p>
          <ul className="msg-itens">
            {itens.map((item) => {
              const produto = porCodigo.get(item.codigo);
              const todas = produto?.unidades ?? [];
              return (
                <li key={item.codigo} className="msg-item">
                  <div className="msg-item-topo">
                    <strong>{item.descricao}</strong>
                    <button type="button" className="msg-remover" onClick={() => aoMudar(itens.filter((i) => i.codigo !== item.codigo))} aria-label={`Tirar ${item.descricao}`}>
                      Tirar
                    </button>
                  </div>
                  <div className="msg-unidades" role="group" aria-label={`Unidades de ${item.descricao}`}>
                    {todas.map((u) => (
                      <button key={u} type="button" className={item.unidades.includes(u) ? 'msg-chip ligado' : 'msg-chip'} aria-pressed={item.unidades.includes(u)} onClick={() => alternarUnidade(item, u)}>
                        {u} <small>{kgBr(item.quantidades[u] ?? 0)} kg</small>
                      </button>
                    ))}
                  </div>
                  <label className="msg-preco">
                    <span className="msg-preco-campo">
                      <span aria-hidden="true">R$</span>
                      <input inputMode="decimal" value={item.preco} placeholder="0,00" aria-label={`Preço de ${item.descricao} por kg`} onChange={(e) => alterar(item.codigo, { preco: e.target.value })} />
                      <span aria-hidden="true">/kg</span>
                    </span>
                    <small>
                      {produto?.preco == null
                        ? 'Não está na tabela da semana: digite o preço.'
                        : produto.regua == null
                          ? 'Preço da tabela da semana.'
                          : `Tabela da semana · mínimo ${precoBr(produto.regua)}`}
                    </small>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {itens.length > 0 && (
        <div className="msg-barra" role="region" aria-label="Mensagem pronta">
          <button type="button" className="btn ghost" onClick={() => document.getElementById('mensagem-estoque')?.scrollIntoView({ block: 'start' })}>
            Ver ({itens.length})
          </button>
          <button type="button" className="btn" disabled={!texto} onClick={() => void copiar()}>
            {copiada ? 'Mensagem copiada' : 'Copiar para WhatsApp'}
          </button>
        </div>
      )}
    </aside>
  );
}
