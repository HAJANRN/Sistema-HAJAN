import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import { todayISO } from '../../utils';
import { dataBr, filtrarEstoque, kgBr, textoParaCliente, type EstoqueDisponivel as Estoque } from '../../vendas/estoque';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

/** Bloco "Disponível hoje" da guia Vendas: o que há em estoque para oferecer ao cliente. */
export function EstoqueDisponivel() {
  const [estoque, setEstoque] = useState<Estoque | null | undefined>(undefined);
  const [aberto, setAberto] = useState(true);
  const [busca, setBusca] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const resposta = await api.estoque();
      setEstoque('vazio' in resposta ? null : resposta);
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar o estoque'));
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const copiar = async () => {
    if (!estoque) return;
    try {
      await navigator.clipboard.writeText(textoParaCliente(estoque));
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
      await carregar();
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui enviar a planilha'));
    } finally {
      setEnviando(false);
    }
  };

  const itens = estoque ? filtrarEstoque(estoque.itens, busca) : [];
  const defasada = estoque !== null && estoque !== undefined && estoque.data !== todayISO();

  return (
    <div className="card vendas-estoque">
      <div className="vendas-estoque-topo">
        <h3>Disponível hoje</h3>
        {estoque && (
          <span className={defasada ? 'vendas-estoque-data defasada' : 'vendas-estoque-data'}>
            Planilha de {dataBr(estoque.data)}
            {defasada ? ' — não é de hoje' : ''}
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
        <>
          <input
            type="search"
            placeholder="Buscar por produto ou código"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar no estoque"
          />
          <div className="table-wrap">
            <table className="vendas-estoque-tabela">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th className="num">Disponível (kg)</th>
                  <th className="num">Estoque pronto (kg)</th>
                  <th className="num">Carteira alocada (kg)</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((i) => (
                  <tr key={i.codigo}>
                    <td>{i.descricao}</td>
                    <td className="num">{kgBr(i.disponibilidade)}</td>
                    <td className="num">{kgBr(i.estoquePronto)}</td>
                    <td className="num">{kgBr(i.carteiraAlocada)}</td>
                  </tr>
                ))}
                {!itens.length && (
                  <tr>
                    <td colSpan={4}>Nenhum produto encontrado.</td>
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
