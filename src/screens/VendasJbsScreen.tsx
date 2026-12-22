import { useEffect, useState } from 'react';
import { api } from '../api';
import type { BaseEmissor } from '../emissor/tipos';
import { todayISO } from '../utils';
import { vendaVazia, type VendaForm } from '../vendas/venda';
import { PiCarteira } from './vendas/PiCarteira';
import { CargasSugeridas } from './vendas/CargasSugeridas';
import { EstoqueDisponivel } from './vendas/EstoqueDisponivel';
import { FormularioVenda } from './vendas/FormularioVenda';
import { salvarVenda } from './vendas/VendasRegistradas';
import '../vendas.css';

const mensagem = (cause: unknown, padrao: string) => (cause instanceof Error ? cause.message : padrao);

type Aba = 'estoque' | 'cargas' | 'pis';

/** Vendas para grandes contas: cadastra a venda e baixa a planilha e o PI para enviar à JBS. */
export function VendasJbsScreen() {
  const [base, setBase] = useState<BaseEmissor | null>(null);
  const [edicao, setEdicao] = useState<VendaForm | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>('estoque');

  useEffect(() => {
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
  }, []);

  const salvar = async (venda: VendaForm): Promise<string | null> => {
    try {
      const salvou = await salvarVenda(venda);
      setEdicao(null);
      setAviso(`${salvou} Ela fica em Caixaria › Vendas registradas.`);
      return null;
    } catch (cause) {
      return mensagem(cause, 'não consegui salvar a venda');
    }
  };

  if (edicao) {
    return (
      <section className="vendas-screen">
        <FormularioVenda inicial={edicao} editando={false} base={base} onSalvar={salvar} onCancelar={() => setEdicao(null)} />
      </section>
    );
  }

  return (
    <section className="vendas-screen">
      <div className="vendas-topo">
        <div className="vendas-abas" role="group" aria-label="O que mostrar">
          <button type="button" aria-pressed={aba === 'estoque'} onClick={() => setAba('estoque')}>
            Estoque
          </button>
          <button type="button" aria-pressed={aba === 'cargas'} onClick={() => setAba('cargas')}>
            Sugestões de carga
          </button>
          <button type="button" aria-pressed={aba === 'pis'} onClick={() => setAba('pis')}>
            PIs da carteira
          </button>
        </div>
        <button type="button" className="btn" onClick={() => setEdicao(vendaVazia(todayISO()))}>
          Nova venda
        </button>
      </div>
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {aviso && <p className="hint vendas-aviso">{aviso}</p>}
      {/* monta só quando aberta: cada abertura busca os pedidos e o estoque mais novos */}
      {aba === 'cargas' && <CargasSugeridas />}
      {/* fica montada: o PDF enviado continua lá ao trocar de aba */}
      <div hidden={aba !== 'pis'}>
        <PiCarteira />
      </div>
      <div hidden={aba !== 'estoque'}>
        <EstoqueDisponivel />
      </div>
    </section>
  );
}
