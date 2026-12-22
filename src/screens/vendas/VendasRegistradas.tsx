import { useCallback, useEffect, useState } from 'react';
import { api, type VendaJbsResumo } from '../../api';
import type { BaseEmissor } from '../../emissor/tipos';
import { todayISO } from '../../utils';
import { paraFormulario, type VendaForm } from '../../vendas/venda';
import { FormularioVenda } from './FormularioVenda';
import '../../vendas.css';

const dataBr = (iso: string) => {
  const [ano, mes, dia] = iso.split('-');
  return dia && mes && ano ? `${dia}/${mes}/${ano}` : iso;
};
const numeroBr = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

/** Dispara um download sem sair da tela (dois seguidos funcionam, diferente de location.assign). */
function baixar(url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Grava a venda, baixa a planilha e o PI e devolve o aviso para a tela. */
export async function salvarVenda(venda: VendaForm, id?: number | null): Promise<string> {
  const salva = await api.vendaJbsSalvar(venda, id);
  baixar(api.vendaJbsPlanilhaUrl(salva.id));
  baixar(api.vendaJbsPiUrl(salva.id));
  return `Venda salva. A planilha e o PI ${salva.empresa} de ${dataBr(salva.embarque)} estão sendo baixados.`;
}

/** Guia "Vendas registradas" da Caixaria. Relê a lista cada vez que é aberta. */
export function VendasRegistradas({ ativa, base }: { ativa: boolean; base: BaseEmissor }) {
  const [lista, setLista] = useState<VendaJbsResumo[] | null>(null);
  const [edicao, setEdicao] = useState<{ id: number | null; venda: VendaForm } | null>(null);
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
    if (ativa) void carregar();
  }, [ativa, carregar]);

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
      setAviso(await salvarVenda(venda, edicao?.id));
      setEdicao(null);
      await carregar();
      return null;
    } catch (cause) {
      return mensagem(cause, 'não consegui salvar a venda');
    }
  };

  if (edicao) {
    return (
      <div className="vendas-screen">
        <FormularioVenda inicial={edicao.venda} editando={edicao.id != null} base={base} onSalvar={salvar} onCancelar={() => setEdicao(null)} />
      </div>
    );
  }

  return (
    <div className="vendas-registradas">
      {erro && (
        <p className="alert" role="alert">
          {erro}{' '}
          <button type="button" className="btn ghost small" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </p>
      )}
      {aviso && <p className="hint vendas-aviso">{aviso}</p>}
      {lista === null && !erro && <p className="hint">Carregando vendas…</p>}
      {lista !== null && lista.length === 0 && (
        <p className="card hint">Nenhuma venda registrada ainda. Cadastre a venda em Vendas, no botão "Nova venda".</p>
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
                  <td data-rotulo="Embarque">{dataBr(venda.embarque)}</td>
                  <td data-rotulo="Empresa" className="vendas-empresa">{venda.empresa}</td>
                  <td data-rotulo="Pedido mãe">{venda.pedido_mae || '—'}</td>
                  <td data-rotulo="Vendedor">{venda.vendedor || '—'}</td>
                  <td data-rotulo="Clientes" className="num">{venda.clientes}</td>
                  <td data-rotulo="Produtos" className="num">{venda.produtos}</td>
                  <td data-rotulo="Total" className="num">{numeroBr(venda.total_qtd)}</td>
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
    </div>
  );
}
