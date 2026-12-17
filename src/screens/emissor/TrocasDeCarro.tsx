import { useCallback, useEffect, useState } from 'react';
import { api, type TrocaDeCarro } from '../../api';

const SITUACAO: Record<string, { rotulo: string; classe: string }> = {
  movida: { rotulo: 'Trocou de carro', classe: 'ok' },
  incluida: { rotulo: 'Entrou no carro', classe: 'ok' },
  aguardando: { rotulo: 'Aguardando carro novo', classe: 'aviso' },
  travada: { rotulo: 'Travada pelo faturamento', classe: 'aviso' },
  erro: { rotulo: 'Carga ou PDF não refeitos', classe: 'erro' },
  aviso: { rotulo: 'Aviso', classe: 'aviso' },
};
const FONTE: Record<string, string> = { carteira: 'Carteira', instrucao: 'Instrução da JBS', relatorio: 'Faturamento', nota: 'Nota fiscal' };

const dataBr = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

function detalhe(t: TrocaDeCarro): string {
  if (t.situacao === 'incluida') return `Entrou no pedido ${t.para}`;
  if (t.situacao === 'movida' || t.situacao === 'erro') return t.para ? `Pedido ${t.de} → pedido ${t.para}` : `Saiu do pedido ${t.de}`;
  if (t.situacao === 'aguardando') return `Pedido ${t.de} → Inst. Filial ${t.instFilial}, ainda sem pedido`;
  if (t.situacao === 'travada') return `Fica no pedido ${t.de}: já confirmado no faturamento`;
  return t.mensagem;
}

/** Guia Caixaria: o que mudou de carro e botão para conferir de novo. */
export function TrocasDeCarro({ ativa }: { ativa: boolean }) {
  const [trocas, setTrocas] = useState<TrocaDeCarro[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async () => {
    try {
      setTrocas((await api.emissorTrocas()).trocas);
      setErro(null);
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'não consegui carregar as trocas de carro');
    }
  }, []);

  useEffect(() => {
    if (ativa) void carregar();
  }, [ativa, carregar]);

  const conferir = async () => {
    setOcupado(true);
    setErro(null);
    setAviso('');
    try {
      const antes = trocas?.length ? trocas[0].id : 0;
      const resposta = await api.emissorConferirTrocas();
      setTrocas(resposta.trocas);
      const novas = resposta.trocas.filter((t) => t.id > antes).length;
      setAviso(novas ? `${novas} registro(s) novo(s).` : 'Nada mudou desde a última conferência.');
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'não consegui conferir as trocas de carro');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="jbs-trocas">
      <h4>Trocas de carro</h4>
      <p className="hint">
        Cada pedido é refeito pela instrução atual da sua Inst. Filial: entra o cliente que a instrução tem e o carro
        não, e sai o que ela não traz mais (vai para o carro da instrução que o traz). O faturamento confirma e trava o
        cliente no carro.
      </p>
      <div className="jbs-trocas-barra">
        <button type="button" className="btn" onClick={() => void conferir()} disabled={ocupado}>
          {ocupado ? 'Conferindo…' : 'Conferir trocas agora'}
        </button>
        {aviso && <span role="status">{aviso}</span>}
      </div>
      {erro && <p className="cad-erro" role="alert">{erro}</p>}
      {trocas && !trocas.length && <p className="hint">Nenhuma troca de carro até agora.</p>}
      {trocas && trocas.length > 0 && (
        <table className="jbs-trocas-tabela">
          <thead>
            <tr>
              <th>Quando</th>
              <th>Pedido JBS</th>
              <th>Cliente</th>
              <th>O que houve</th>
              <th>Situação</th>
              <th>Fonte</th>
            </tr>
          </thead>
          <tbody>
            {trocas.map((t) => {
              const situacao = SITUACAO[t.situacao] ?? { rotulo: t.situacao, classe: 'aviso' };
              return (
                <tr key={t.id}>
                  <td>{dataBr(t.quando)}</td>
                  <td>{t.pedidoJbs}</td>
                  <td>{t.cliente}</td>
                  <td>{detalhe(t)}{t.situacao === 'erro' && t.mensagem ? ` (${t.mensagem})` : ''}</td>
                  <td><span className={`jbs-trocas-situacao ${situacao.classe}`}>{situacao.rotulo}</span></td>
                  <td>{FONTE[t.fonte] ?? t.fonte}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
