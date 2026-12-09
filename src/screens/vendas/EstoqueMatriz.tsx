import { useMemo } from 'react';
import { dataBr, kgBr, linhasMatriz, nomeTemperatura, type ProdutoDisponivel, type ProdutosDisponiveis } from '../../vendas/estoque';

interface Props {
  dados: ProdutosDisponiveis;
  unidadesMarcadas: string[];
  aoMarcarUnidades: (unidades: string[]) => void;
  busca: string;
  aoBuscar: (busca: string) => void;
  aoFiltrar: (campo: 'data' | 'temperatura', valor: string) => void;
  codigosEscolhidos: Set<string>;
  aoAlternar: (produtos: ProdutoDisponivel[]) => void;
}

/** Consulta: produtos com estoque, uma coluna de kg por unidade marcada. Marcar a linha leva o produto à mensagem. */
export function EstoqueMatriz({ dados, unidadesMarcadas, aoMarcarUnidades, busca, aoBuscar, aoFiltrar, codigosEscolhidos, aoAlternar }: Props) {
  const linhas = useMemo(() => linhasMatriz(dados.produtos, unidadesMarcadas, busca), [dados.produtos, unidadesMarcadas, busca]);
  const visiveis = linhas.map((l) => l.produto);
  const todosMarcados = visiveis.length > 0 && visiveis.every((p) => codigosEscolhidos.has(p.codigo));
  const alternarUnidade = (u: string) =>
    aoMarcarUnidades(unidadesMarcadas.includes(u) ? unidadesMarcadas.filter((x) => x !== u) : [...unidadesMarcadas, u]);
  // mantém a ordem das colunas igual à ordem da lista de unidades
  const colunas = dados.unidades.filter((u) => unidadesMarcadas.includes(u));

  return (
    <div className="est-consulta">
      <div className="est-filtros">
        <label>
          <span>Data da disponibilidade</span>
          <select value={dados.data} onChange={(e) => aoFiltrar('data', e.target.value)}>
            {dados.datas.map((d) => (
              <option key={d} value={d}>
                {dataBr(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Tipo</span>
          <select value={dados.temperatura} onChange={(e) => aoFiltrar('temperatura', e.target.value)}>
            {dados.temperaturas.map((t) => (
              <option key={t} value={t}>
                {nomeTemperatura(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="est-busca">
          <span>Buscar produto</span>
          <input type="search" placeholder="Nome ou código" value={busca} onChange={(e) => aoBuscar(e.target.value)} autoComplete="off" />
        </label>
      </div>

      <div className="est-unidades" role="group" aria-label="Unidades">
        <span className="est-unidades-titulo">Unidades</span>
        {dados.unidades.map((u) => (
          <button key={u} type="button" className={unidadesMarcadas.includes(u) ? 'est-chip ligado' : 'est-chip'} aria-pressed={unidadesMarcadas.includes(u)} onClick={() => alternarUnidade(u)}>
            {u}
          </button>
        ))}
        <button type="button" className="est-atalho" onClick={() => aoMarcarUnidades([...dados.unidades])}>
          Todas
        </button>
        <button type="button" className="est-atalho" onClick={() => aoMarcarUnidades([])}>
          Limpar
        </button>
      </div>

      {!colunas.length ? (
        <p className="est-vazio">Marque ao menos uma unidade para ver o estoque.</p>
      ) : (
        <div className="est-tabela-wrap">
          <table className="est-tabela">
            <thead>
              <tr>
                <th className="est-col-marca">
                  <input type="checkbox" checked={todosMarcados} disabled={!visiveis.length} onChange={() => aoAlternar(visiveis)} aria-label="Marcar todos os produtos da lista" />
                </th>
                <th className="est-col-produto">Produto</th>
                {colunas.map((u) => (
                  <th key={u} className="num">
                    {u}
                  </th>
                ))}
                {colunas.length > 1 && <th className="num est-col-total">Total</th>}
                <th className="num">Preço/kg</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map(({ produto, total }) => {
                const marcado = codigosEscolhidos.has(produto.codigo);
                return (
                  <tr key={produto.codigo} className={marcado ? 'marcada' : ''} onClick={() => aoAlternar([produto])}>
                    <td className="est-col-marca">
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() => aoAlternar([produto])}
                        onClick={(e) => e.stopPropagation()}
                        aria-label={`Colocar ${produto.descricao} na mensagem`}
                      />
                    </td>
                    <td className="est-col-produto">{produto.descricao}</td>
                    {colunas.map((u) => (
                      <td key={u} className={produto.quantidades[u] ? 'num' : 'num nada'}>
                        {produto.quantidades[u] ? kgBr(produto.quantidades[u]) : '—'}
                      </td>
                    ))}
                    {colunas.length > 1 && <td className="num est-col-total">{kgBr(total)}</td>}
                    <td className={produto.preco === null ? 'num nada' : 'num'}>
                      {produto.preco === null ? 'sem preço' : produto.preco.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                );
              })}
              {!linhas.length && (
                <tr>
                  <td colSpan={colunas.length + 4} className="est-vazio">
                    Nenhum produto encontrado nas unidades marcadas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="est-rodape">
        {linhas.length} {linhas.length === 1 ? 'produto' : 'produtos'} com estoque. Marque as linhas para montar a mensagem.
      </p>
    </div>
  );
}
