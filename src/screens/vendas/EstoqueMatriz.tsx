import { useMemo, useState } from 'react';
import {
  dataBr,
  kgBr,
  linhasMatriz,
  nomeSemCodigo,
  nomeTemperatura,
  ordenarLinhas,
  ORDENS_ESTOQUE,
  type OrdemEstoque,
  type ProdutoDisponivel,
  type ProdutosDisponiveis,
} from '../../vendas/estoque';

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
  const [ordem, setOrdem] = useState<OrdemEstoque>('nome');
  const linhas = useMemo(
    () => ordenarLinhas(linhasMatriz(dados.produtos, unidadesMarcadas, busca), ordem),
    [dados.produtos, unidadesMarcadas, busca, ordem],
  );
  const visiveis = linhas.map((l) => l.produto);
  const todosMarcados = visiveis.length > 0 && visiveis.every((p) => codigosEscolhidos.has(p.codigo));
  const alternarUnidade = (u: string) =>
    aoMarcarUnidades(unidadesMarcadas.includes(u) ? unidadesMarcadas.filter((x) => x !== u) : [...unidadesMarcadas, u]);
  // mantém a ordem das colunas igual à ordem da lista de unidades
  const colunas = dados.unidades.filter((u) => unidadesMarcadas.includes(u));

  /** Maior quantidade na tela: base da barra que compara o volume de cada célula. */
  const maior = Math.max(1, ...linhas.flatMap((l) => colunas.map((u) => l.produto.quantidades[u] ?? 0)));

  return (
    <div className="est-consulta">
      <div className="est-filtros">
        <label className="est-busca">
          <span>Buscar produto</span>
          <input type="search" placeholder="Nome ou código" value={busca} onChange={(e) => aoBuscar(e.target.value)} autoComplete="off" />
        </label>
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
        <label>
          <span>Ordenar por</span>
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemEstoque)}>
            {ORDENS_ESTOQUE.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.nome}
              </option>
            ))}
          </select>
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
                <th className="num">Preço/kg</th>
                {colunas.map((u) => (
                  <th key={u} className="num">
                    {u} <small>kg</small>
                  </th>
                ))}
                {colunas.length > 1 && <th className="num est-col-total">Total</th>}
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
                    <td className="est-col-produto">
                      <span className="est-nome">{nomeSemCodigo(produto.descricao, produto.codigo)}</span>
                      <small>{produto.codigo}</small>
                    </td>
                    <td className={produto.preco === null ? 'num est-preco nada' : 'num est-preco'}>
                      {produto.preco === null ? 'sem preço' : `R$ ${produto.preco.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                    </td>
                    {colunas.map((u) => (
                      <td key={u} data-unidade={u} className={produto.quantidades[u] ? 'num est-qtd' : 'num est-qtd nada'}>
                        {produto.quantidades[u] ? kgBr(produto.quantidades[u]) : '—'}
                        {produto.quantidades[u] ? <i aria-hidden="true" style={{ width: `${(produto.quantidades[u] / maior) * 100}%` }} /> : null}
                      </td>
                    ))}
                    {colunas.length > 1 && <td data-unidade="Total" className={colunas.filter((u) => produto.quantidades[u]).length > 1 ? 'num est-col-total' : 'num est-col-total unico'}>{kgBr(total)}</td>}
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
