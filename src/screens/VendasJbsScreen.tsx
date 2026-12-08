import { useCallback, useEffect, useState } from 'react';
import { api, type VendaJbsResumo } from '../api';
import type { BaseEmissor } from '../emissor/tipos';
import { todayISO } from '../utils';
import { paraFormulario, vendaVazia, type VendaForm } from '../vendas/venda';
import { FormularioVenda } from './vendas/FormularioVenda';
import '../vendas.css';

const dataBr = (iso: string) => {
  const [ano, mes, dia] = iso.split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
};
const numeroBr = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

type Edicao = { id: number | null; venda: VendaForm };

/** Dispara um download sem sair da tela (dois seguidos funcionam, diferente de location.assign). */
function baixar(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Vendas para grandes contas: cadastra a venda e baixa a planilha e o PI para enviar à JBS. */
export function VendasJbsScreen() {
  const [lista, setLista] = useState<VendaJbsResumo[] | null>(null);
  const [base, setBase] = useState<BaseEmissor | null>(null);
  const [edicao, setEdicao] = useState<Edicao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      setLista(await api.vendasJbs());
      setErro(null);
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui carregar as vendas'));
    }
  }, []);

  useEffect(() => {
    void carregar();
    const controle = new AbortController();
    api
      .emissorBase(controle.signal)
      .then((dados) => {
        if (!controle.signal.aborted) setBase(dados);
      })
      .catch((cause) => {
        if (!controle.signal.aborted) setErro(mensagem(cause, 'não consegui carregar clientes e produtos'));
      });
    return () => controle.abort();
  }, [carregar]);

  const abrir = async (id: number, duplicar = false) => {
    setAviso(null);
    try {
      const salva = await api.vendaJbs(id);
      const venda = paraFormulario(salva);
      setEdicao(duplicar ? { id: null, venda: { ...venda, pedido_mae: '', embarque: todayISO() } } : { id, venda });
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui abrir a venda'));
    }
  };

  const apagar = async (venda: VendaJbsResumo) => {
    if (!window.confirm(`Apagar a venda ${venda.empresa} de ${dataBr(venda.embarque)}? Isso não pode ser desfeito.`)) return;
    try {
      await api.vendaJbsApagar(venda.id);
      await carregar();
    } catch (cause) {
      setErro(mensagem(cause, 'não consegui apagar a venda'));
    }
  };

  const salvar = async (venda: VendaForm): Promise<string | null> => {
    try {
      const salva = await api.vendaJbsSalvar(venda, edicao?.id);
      baixar(api.vendaJbsPlanilhaUrl(salva.id));
      baixar(api.vendaJbsPiUrl(salva.id));
      setEdicao(null);
      setAviso(`Venda salva. A planilha e o PI ${salva.empresa} de ${dataBr(salva.embarque)} estão sendo baixados.`);
      await carregar();
      return null;
    } catch (cause) {
      return mensagem(cause, 'não consegui salvar a venda');
    }
  };

  if (edicao) {
    return (
      <section className="vendas-screen">
        <FormularioVenda
          inicial={edicao.venda}
          editando={edicao.id != null}
          base={base}
          onSalvar={salvar}
          onCancelar={() => setEdicao(null)}
        />
      </section>
    );
  }

  return (
    <section className="vendas-screen">
      <div className="card vendas-topo">
        <div>
          <h2>Vendas</h2>
          <p className="hint">Cadastre cada venda para a JBS. Ao salvar, o sistema baixa a planilha e o PI para você enviar.</p>
        </div>
        <button type="button" className="btn" onClick={() => setEdicao({ id: null, venda: vendaVazia(todayISO()) })}>
          Nova venda
        </button>
      </div>
      {aviso && <p className="hint vendas-aviso">{aviso}</p>}
      {erro && (
        <p className="alert" role="alert">
          {erro}{' '}
          <button type="button" className="btn ghost small" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </p>
      )}
      {lista === null && !erro && <p className="hint">Carregando vendas…</p>}
      {lista !== null && lista.length === 0 && (
        <p className="card hint">Nenhuma venda registrada ainda. Clique em "Nova venda" para começar.</p>
      )}
      {lista !== null && lista.length > 0 && (
        <div className="card vendas-lista">
          <table>
            <thead>
              <tr>
                <th>Embarque</th>
                <th>Empresa</th>
                <th>Pedido mãe</th>
                <th>Vendedor</th>
                <th className="num">Clientes</th>
                <th className="num">Produtos</th>
                <th className="num">Total</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {lista.map((venda) => (
                <tr key={venda.id}>
                  <td>{dataBr(venda.embarque)}</td>
                  <td>{venda.empresa}</td>
                  <td>{venda.pedido_mae || '—'}</td>
                  <td>{venda.vendedor || '—'}</td>
                  <td className="num">{venda.clientes}</td>
                  <td className="num">{venda.produtos}</td>
                  <td className="num">{numeroBr(venda.total_qtd)}</td>
                  <td className="vendas-acoes">
                    <a className="btn small" href={api.vendaJbsPlanilhaUrl(venda.id)} title="Baixar a planilha para enviar à JBS">
                      Planilha
                    </a>
                    <a className="btn ghost small" href={api.vendaJbsPiUrl(venda.id)} title="Baixar o pedido comercial (PI) de cada cliente">
                      PI
                    </a>
                    <button type="button" className="btn ghost small" onClick={() => void abrir(venda.id)}>
                      Editar
                    </button>
                    <button type="button" className="btn ghost small" title="Cria uma venda nova com os mesmos dados" onClick={() => void abrir(venda.id, true)}>
                      Copiar venda
                    </button>
                    <button type="button" className="btn ghost small" onClick={() => void apagar(venda)}>
                      Apagar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
