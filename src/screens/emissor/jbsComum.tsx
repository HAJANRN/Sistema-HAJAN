import { useState } from 'react';
import { FileUp } from 'lucide-react';
import { formatarMoeda, formatarNumero } from '../../emissor/formato';
import type { LinhaJbs, PedidoJbs, StatusJbs } from '../../emissor/tipos';

const ROTULO_CONTAGEM: Record<StatusJbs['tipo'], string> = {
  gerado: 'com pedido',
  provavel: 'provável',
  pendente: 'sem pedido',
};

function textoStatus(status: StatusJbs): string {
  const numeros = status.numeros.join(', ');
  if (status.tipo === 'gerado') return `Pedido gerado · nº ${numeros}`;
  if (status.tipo === 'provavel') return `Provável · nº ${numeros}`;
  return 'Sem pedido';
}

export function SeloStatus({ status }: { status: StatusJbs }) {
  return <span className={`jbs-selo ${status.tipo}`}>{textoStatus(status)}</span>;
}

export function ContagemStatus({ statuses }: { statuses: StatusJbs[] }) {
  const totais = { gerado: 0, provavel: 0, pendente: 0 };
  for (const status of statuses) totais[status.tipo] += 1;
  const tipos = (Object.keys(totais) as StatusJbs['tipo'][]).filter((tipo) => totais[tipo] > 0);
  if (!tipos.length) return null;
  return (
    <div className="jbs-contagem">
      {tipos.map((tipo) => (
        <span key={tipo} className={`jbs-selo ${tipo}`}>
          {totais[tipo]} {ROTULO_CONTAGEM[tipo]}
        </span>
      ))}
    </div>
  );
}

/** Faixa no topo do grupo/instrução: já existe pedido HAJAN para ele? */
export function FaixaStatus({ status, rotulo, extra }: { status: StatusJbs; rotulo: string; extra?: string }) {
  const numeros = status.numeros.join(', ');
  let titulo: string;
  let detalhe: string;
  if (status.tipo === 'gerado') {
    titulo = `Pedido já gerado para esta ${rotulo}: nº ${numeros}`;
    detalhe = 'Gerar de novo cria outro pedido com o próximo número.';
  } else if (status.tipo === 'provavel') {
    titulo = `Possível pedido já gerado: nº ${numeros}`;
    detalhe = 'Mesma unidade e mesmas datas, mas sem ligação pelo nº do pedido JBS. Confira antes de gerar.';
  } else {
    titulo = `Nenhum pedido HAJAN para esta ${rotulo} ainda`;
    detalhe = 'Pronto para carregar.';
  }
  return (
    <div className={`jbs-faixa ${status.tipo}`}>
      <div>
        <strong>{titulo}</strong>
        <small>{extra ? `${detalhe} ${extra}` : detalhe}</small>
        {status.mudancas?.map((mudanca) => (
          <small key={mudanca} className="jbs-mudanca" role="alert">
            {mudanca}
          </small>
        ))}
      </div>
      <SeloStatus status={status} />
    </div>
  );
}

export function TabelaPrevia({ linhas, modo }: { linhas: LinhaJbs[]; modo: 'grupo' | 'instrucao' }) {
  return (
    <div className="jbs-tabela-wrap">
      <table className="pedidos-table jbs-tabela">
        <thead>
          <tr>
            <th>Entrega</th>
            <th>Escala</th>
            <th>Pedido JBS</th>
            {modo === 'grupo' ? <th>Op.</th> : <th>Representante</th>}
            <th>Cliente</th>
            <th>Destino</th>
            <th>Itens</th>
            <th className="num">Peso (kg)</th>
            {modo === 'grupo' && <th className="num">Valor</th>}
            {modo === 'grupo' && <th>Situação</th>}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={`${linha.entrega}-${linha.pedidoJbs}`}>
              <td className="codigo">{linha.entrega}</td>
              <td>{linha.escala || '—'}</td>
              <td className="codigo">{linha.pedidoJbs}</td>
              {modo === 'grupo' ? <td>{linha.operacao ?? '—'}</td> : <td>{linha.representante || '—'}</td>}
              <td className="jbs-cliente">
                {linha.cliente}
                {(linha.clienteFinal || linha.cidadeFinal) && (
                  <small className="jbs-final">
                    {[linha.clienteFinal, linha.cidadeFinal].filter(Boolean).join(' · ')}
                  </small>
                )}
              </td>
              <td className="jbs-cliente">{linha.destino || '—'}</td>
              <td className="jbs-itens">{linha.itens || '—'}</td>
              <td className="num">{formatarNumero(linha.peso, modo === 'instrucao' ? 3 : 0)}</td>
              {modo === 'grupo' && <td className="num">{formatarMoeda(linha.valor)}</td>}
              {modo === 'grupo' && <td>{linha.situacao || '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Avisos({ avisos }: { avisos: string[] }) {
  if (!avisos.length) return null;
  return (
    <ul className="jbs-avisos">
      {avisos.map((aviso) => (
        <li key={aviso}>{aviso}</li>
      ))}
    </ul>
  );
}

/**
 * "Carregar com o próximo nº" (primário) e "Só carregar entregas". Com pedido já feito, os dois só
 * aparecem depois de marcar "Gerar mesmo assim": o segundo também leva a gerar um número novo.
 */
export function BotoesCarregar({
  pedido,
  onCarregar,
}: {
  pedido: PedidoJbs;
  onCarregar: (pedido: PedidoJbs, comNumero: boolean) => void;
}) {
  // Guarda o pedido confirmado: outro grupo ou outro PDF volta a pedir a confirmação.
  const [confirmado, setConfirmado] = useState<PedidoJbs | null>(null);
  const jaGerado = pedido.status.tipo === 'gerado';
  return (
    <div className="jbs-botoes">
      {jaGerado && (
        <label className="jbs-confirmar">
          <input
            type="checkbox"
            checked={confirmado === pedido}
            onChange={(event) => setConfirmado(event.target.checked ? pedido : null)}
          />
          <span>Gerar mesmo assim (já existe nº {pedido.status.numeros.join(', ')})</span>
        </label>
      )}
      {(!jaGerado || confirmado === pedido) && (
        <>
          <button
            type="button"
            className={jaGerado ? 'btn ghost' : 'btn'}
            onClick={() => onCarregar(pedido, true)}
            title="Carrega entregas, datas, unidade e observação, com o próximo nº da série, A/C Kassius e local Natal."
          >
            {`Abrir para conferir e gerar${pedido.numero ? ` (nº ${pedido.numero})` : ''}`}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => onCarregar(pedido, false)}
            title="Substitui entregas, datas, unidade e observação; mantém nº, A/C e local do pedido atual."
          >
            Só carregar entregas
          </button>
        </>
      )}
    </div>
  );
}

export function CampoPdf({
  rotulo,
  multiplo,
  ocupado,
  onArquivos,
}: {
  rotulo: string;
  multiplo?: boolean;
  ocupado: boolean;
  onArquivos: (arquivos: File[]) => void;
}) {
  return (
    <label className={`jbs-arquivo ${ocupado ? 'ocupado' : ''}`}>
      <FileUp size={18} aria-hidden="true" />
      <span>{ocupado ? 'Lendo o PDF…' : rotulo}</span>
      <input
        type="file"
        accept="application/pdf,.pdf"
        multiple={multiplo}
        disabled={ocupado}
        onChange={(event) => {
          const arquivos = [...(event.target.files ?? [])];
          // Limpa o campo para o mesmo arquivo poder ser enviado de novo.
          event.target.value = '';
          if (arquivos.length) onArquivos(arquivos);
        }}
      />
    </label>
  );
}
