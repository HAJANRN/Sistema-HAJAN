import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { MontarMensagem } from './MontarMensagem';
import { todayISO } from '../../utils';
import {
  dataBr,
  filtrarEstoque,
  kgBr,
  nomeTemperatura,
  textoParaCliente,
  type EstoqueDisponivel as Estoque,
  type FiltroEstoque,
} from '../../vendas/estoque';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

/** Bloco "Disponível" da guia Vendas: o que há em estoque, por unidade, data e tipo, para oferecer ao cliente. */
export function EstoqueDisponivel() {
  const [estoque, setEstoque] = useState<Estoque | null | undefined>(undefined);
  const [aberto, setAberto] = useState(true);
  const [aba, setAba] = useState<'consultar' | 'mensagem'>('consultar');
  const [busca, setBusca] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async (filtro: Partial<FiltroEstoque> = {}, abrirEmHoje = false) => {
    try {
      let resposta = await api.estoque(filtro);
      // A data marcada na planilha costuma ser a do dia seguinte: abre no dia de hoje quando ele existe.
      const hoje = todayISO();
      if (abrirEmHoje && !('vazio' in resposta) && resposta.datas.includes(hoje) && resposta.selecionado.data !== hoje) {
        resposta = await api.estoque({ ...resposta.selecionado, data: hoje });
      }
      setEstoque('vazio' in resposta ? null : resposta);
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar o estoque'));
    }
  }, []);

  useEffect(() => {
    void carregar({}, true);
  }, [carregar]);

  const escolher = (campo: keyof FiltroEstoque, valor: string) => {
    if (!estoque) return;
    void carregar({ ...estoque.selecionado, [campo]: valor });
  };

  const copiar = async () => {
    if (!estoque) return;
    try {
      await navigator.clipboard.writeText(textoParaCliente({ ...estoque.selecionado, itens: estoque.itens }));
      setAviso('Lista copiada. É só colar no e-mail ou no WhatsApp do cliente.');
    } catch {
      setAviso('Não consegui copiar. Selecione o texto da tabela e copie à mão.');
    }
  };

  const enviar = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    setEnviando(true);
    try {
      const r = await api.estoqueEnviar(arquivo);
      setAviso(r.salvo ? `Planilha de ${dataBr(r.data)} recebida.` : 'Essa planilha é mais antiga que a que já está no sistema.');
      await carregar({}, true);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui enviar a planilha'));
    } finally {
      setEnviando(false);
    }
  };

  const itens = estoque ? filtrarEstoque(estoque.itens, busca) : [];
  const semHoje = estoque !== null && estoque !== undefined && !estoque.datas.includes(todayISO());

  return (
    <div className="card vendas-estoque">
      <div className="vendas-estoque-topo">
        <h3>Estoque disponível</h3>
        {estoque && (
          <span className={semHoje ? 'vendas-estoque-data defasada' : 'vendas-estoque-data'}>
            Planilha de {dataBr(estoque.planilha)}
            {semHoje ? ' — sem estoque de hoje nesta planilha' : ''}
          </span>
        )}
        <span className="vendas-estoque-acoes">
          <label className="btn ghost small">
            {enviando ? 'Enviando…' : 'Enviar planilha'}
            <input
              type="file"
              accept=".xlsb"
              hidden
              disabled={enviando}
              onChange={(e) => {
                void enviar(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {estoque && (
            <button type="button" className="btn ghost small" onClick={() => void copiar()}>
              Copiar lista
            </button>
          )}
          <button type="button" className="btn ghost small" onClick={() => setAberto(!aberto)}>
            {aberto ? 'Recolher' : 'Abrir'}
          </button>
        </span>
      </div>
      {aviso && <p className="hint">{aviso}</p>}
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {aberto && estoque === null && <p className="hint">Nenhuma planilha de estoque recebida ainda.</p>}
      {aberto && estoque && (
        <div className="vendas-estoque-abas" role="tablist" aria-label="Estoque">
          <button type="button" role="tab" aria-selected={aba === 'consultar'} className={aba === 'consultar' ? 'ativa' : ''} onClick={() => setAba('consultar')}>
            Consultar
          </button>
          <button type="button" role="tab" aria-selected={aba === 'mensagem'} className={aba === 'mensagem' ? 'ativa' : ''} onClick={() => setAba('mensagem')}>
            Montar mensagem
          </button>
        </div>
      )}
      {aberto && estoque && aba === 'mensagem' && (
        <MontarMensagem
          data={estoque.selecionado.data}
          temperatura={estoque.selecionado.temperatura}
          datas={estoque.datas}
          temperaturas={estoque.temperaturas}
          aoEscolher={escolher}
        />
      )}
      {aberto && estoque && aba === 'consultar' && (
        <>
          <div className="vendas-estoque-filtros">
            <label>
              <span>Unidade</span>
              <select value={estoque.selecionado.unidade} onChange={(e) => escolher('unidade', e.target.value)}>
                {estoque.unidades.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Data da disponibilidade</span>
              <select value={estoque.selecionado.data} onChange={(e) => escolher('data', e.target.value)}>
                {estoque.datas.map((d) => (
                  <option key={d} value={d}>
                    {dataBr(d)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Tipo</span>
              <select value={estoque.selecionado.temperatura} onChange={(e) => escolher('temperatura', e.target.value)}>
                {estoque.temperaturas.map((t) => (
                  <option key={t} value={t}>
                    {nomeTemperatura(t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="vendas-estoque-busca">
              <span>Buscar</span>
              <input
                type="search"
                placeholder="Produto ou código"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                aria-label="Buscar no estoque"
              />
            </label>
          </div>
          <div className="table-wrap">
            <table className="vendas-estoque-tabela">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th className="num">Disponível (kg)</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.codigo}>
                    <td>{i.descricao}</td>
                    <td className="num">{kgBr(i.disponibilidade)}</td>
                  </tr>
                ))}
                {!itens.length && (
                  <tr>
                    <td colSpan={2}>Nenhum produto encontrado.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
