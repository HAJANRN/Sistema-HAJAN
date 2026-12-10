import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { todayISO } from '../../utils';
import { ajustarUnidades, dataBr, type ProdutoDisponivel, type ProdutosDisponiveis } from '../../vendas/estoque';
import { podarSelecao, type ItemMensagem } from '../../vendas/mensagem';
import { EstoqueMatriz } from './EstoqueMatriz';
import { MontarMensagem } from './MontarMensagem';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);
const precoBr = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function itemDoProduto(produto: ProdutoDisponivel, unidades: string[]): ItemMensagem {
  return {
    codigo: produto.codigo,
    descricao: produto.descricao,
    unidades: produto.unidades.filter((u) => unidades.includes(u)),
    quantidades: produto.quantidades,
    preco: produto.preco === null ? '' : precoBr(produto.preco),
  };
}

/** Bloco "Estoque disponível" da guia Vendas: consulta por várias unidades e mensagem para o cliente, na mesma tela. */
export function EstoqueDisponivel() {
  const [dados, setDados] = useState<ProdutosDisponiveis | null | undefined>(undefined);
  const [unidadesMarcadas, setUnidadesMarcadas] = useState<string[] | null>(null);
  const [itens, setItens] = useState<ItemMensagem[]>([]);
  const [busca, setBusca] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<'planilha' | 'tabela' | null>(null);

  const menuArquivos = useRef<HTMLDetailsElement>(null);

  // <details> não fecha sozinho: fecha ao clicar fora ou apertar Esc.
  useEffect(() => {
    const fechar = (evento: Event) => {
      const menu = menuArquivos.current;
      if (!menu?.open) return;
      if (evento instanceof KeyboardEvent ? evento.key !== 'Escape' : menu.contains(evento.target as Node)) return;
      menu.open = false;
    };
    document.addEventListener('pointerdown', fechar);
    document.addEventListener('keydown', fechar);
    return () => {
      document.removeEventListener('pointerdown', fechar);
      document.removeEventListener('keydown', fechar);
    };
  }, []);

  const carregar = useCallback(async (filtro: Partial<{ data: string; temperatura: string }> = {}, abrirEmHoje = false) => {
    try {
      let resposta = await api.estoqueDisponivel(filtro);
      const hoje = todayISO();
      // A data marcada na planilha costuma ser a do dia seguinte: abre no dia de hoje quando ele existe.
      if (abrirEmHoje && !('vazio' in resposta) && resposta.datas.includes(hoje) && resposta.data !== hoje) {
        resposta = await api.estoqueDisponivel({ data: hoje, temperatura: resposta.temperatura });
      }
      if ('vazio' in resposta) {
        setDados(null);
        return;
      }
      setDados(resposta);
      setUnidadesMarcadas((atuais) => ajustarUnidades(atuais, resposta.unidades));
      setItens((atuais) => podarSelecao(atuais, resposta.produtos));
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar o estoque'));
    }
  }, []);

  useEffect(() => {
    void carregar({}, true);
  }, [carregar]);

  const filtrar = (campo: 'data' | 'temperatura', valor: string) => {
    if (!dados) return;
    void carregar({ data: dados.data, temperatura: dados.temperatura, [campo]: valor });
  };

  /** Marca ou desmarca produtos da tabela: se todos já estão na mensagem, tira; senão põe os que faltam. */
  const alternar = (produtos: ProdutoDisponivel[]) => {
    const marcadas = unidadesMarcadas ?? [];
    setItens((atuais) => {
      const noItens = new Set(atuais.map((i) => i.codigo));
      const codigos = new Set(produtos.map((p) => p.codigo));
      if (produtos.every((p) => noItens.has(p.codigo))) return atuais.filter((i) => !codigos.has(i.codigo));
      return [...atuais, ...produtos.filter((p) => !noItens.has(p.codigo)).map((p) => itemDoProduto(p, marcadas))];
    });
  };

  const enviar = async (tipo: 'planilha' | 'tabela', arquivo: File | undefined) => {
    if (!arquivo) return;
    setEnviando(tipo);
    if (menuArquivos.current) menuArquivos.current.open = false;
    try {
      if (tipo === 'planilha') {
        const r = await api.estoqueEnviar(arquivo);
        setAviso(r.salvo ? `Planilha de ${dataBr(r.data)} recebida.` : 'Essa planilha é mais antiga que a que já está no sistema.');
      } else {
        const r = await api.estoquePrecosEnviar(arquivo);
        setAviso(`Tabela recebida: ${r.itens} produtos com preço (${r.vigencia || 'sem vigência'}).`);
      }
      await carregar({}, true);
    } catch (cause) {
      setErro(mensagem(cause, `não consegui enviar a ${tipo === 'planilha' ? 'planilha' : 'tabela de preços'}`));
    } finally {
      setEnviando(null);
    }
  };

  const semHoje = Boolean(dados) && !dados?.datas.includes(todayISO());

  return (
    <div className="vendas-estoque">
      <div className="vendas-estoque-topo">
        {dados && (
          <p className={semHoje ? 'est-frescor defasada' : 'est-frescor'}>
            {semHoje ? `Sem estoque de hoje. Planilha de ${dataBr(dados.planilha)}.` : `Planilha de ${dataBr(dados.planilha)}`}
          </p>
        )}
        <details className="est-arquivos" ref={menuArquivos}>
          <summary className="btn ghost small">Atualizar arquivos</summary>
          <div className="est-arquivos-menu">
            <p>Eles chegam sozinhos por e-mail. Envie aqui só se não chegarem.</p>
            <label className="btn ghost small">
              {enviando === 'planilha' ? 'Enviando…' : 'Enviar planilha de estoque'}
              <input type="file" accept=".xlsb" className="est-arquivo" disabled={enviando !== null} onChange={(e) => { void enviar('planilha', e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <label className="btn ghost small">
              {enviando === 'tabela' ? 'Enviando…' : 'Enviar tabela de preços'}
              <input type="file" accept=".xlsx,.xlsm" className="est-arquivo" disabled={enviando !== null} onChange={(e) => { void enviar('tabela', e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
        </details>
      </div>
      {enviando && <p className="hint" role="status">Enviando {enviando === 'planilha' ? 'a planilha' : 'a tabela de preços'}…</p>}
      {aviso && <p className="hint">{aviso}</p>}
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {dados === undefined && !erro && <p className="hint">Carregando estoque…</p>}
      {dados === null && <p className="hint">Nenhuma planilha de estoque recebida ainda. Envie por “Atualizar arquivos”.</p>}
      {dados && (
        <div className="est-grade">
          <EstoqueMatriz
            dados={dados}
            unidadesMarcadas={unidadesMarcadas ?? []}
            aoMarcarUnidades={setUnidadesMarcadas}
            busca={busca}
            aoBuscar={setBusca}
            aoFiltrar={filtrar}
            codigosEscolhidos={new Set(itens.map((i) => i.codigo))}
            aoAlternar={alternar}
          />
          <MontarMensagem dados={dados} itens={itens} aoMudar={setItens} />
        </div>
      )}
    </div>
  );
}
