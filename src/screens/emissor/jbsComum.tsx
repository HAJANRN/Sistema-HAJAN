import { useState } from 'react';
import { ArrowRight, Building2, CalendarClock, FileUp, Hash, ListPlus, MapPin, Package, RefreshCw, TriangleAlert, Truck, UserRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatarMoeda, formatarNumero } from '../../emissor/formato';
import { separarAvisos } from '../../emissor/avisos';
import type { AlteracaoPedido, ItemAlteracao, LinhaJbs, PedidoJbs, StatusJbs, TipoAlteracao } from '../../emissor/tipos';

/** Leva ao pedido feito o que mudou; `pedidoTodo` muda também datas e local de um pedido com outra instrução. */
export type Atualizar = (numero: string, pedidoTodo?: boolean) => Promise<string>;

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
export function FaixaStatus({
  status,
  rotulo,
  extra,
  aoAtualizar,
}: {
  status: StatusJbs;
  rotulo: string;
  extra?: string;
  /** Atualiza o pedido feito com o que a instrução trouxe; devolve o resumo do que mudou. */
  aoAtualizar?: Atualizar;
}) {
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
  const detalhado = Boolean(status.alteracoes?.length);
  return (
    <>
      <div className={`jbs-faixa ${status.tipo}`}>
        <div>
          <strong>{titulo}</strong>
          <small>{extra ? `${detalhe} ${extra}` : detalhe}</small>
          {status.datas?.map((linha) => (
            <small key={linha} className="jbs-datas">
              {linha}
            </small>
          ))}
          {!detalhado &&
            status.mudancas?.map((mudanca) => (
              <small key={mudanca} className="jbs-mudanca" role="alert">
                {mudanca}
              </small>
            ))}
        </div>
        <SeloStatus status={status} />
      </div>
      {detalhado && <PainelAlteracoes alteracoes={status.alteracoes ?? []} aoAtualizar={aoAtualizar} />}
    </>
  );
}

const ICONE_ALTERACAO: Record<TipoAlteracao, LucideIcon> = {
  instfilial: Hash,
  local: MapPin,
  carro: Truck,
  motorista: UserRound,
  transportadora: Building2,
  entregas: ListPlus,
  embarque: CalendarClock,
  entrega: CalendarClock,
  produtos: Package,
};

function LinhaAlteracao({ item }: { item: ItemAlteracao }) {
  const Icone = ICONE_ALTERACAO[item.tipo];
  return (
    <li className={`jbs-alt-linha ${item.tipo}`}>
      <span className="jbs-alt-icone" aria-hidden="true">
        <Icone size={16} />
      </span>
      <div className="jbs-alt-corpo">
        <span className="jbs-alt-rotulo">
          {item.rotulo}
          {item.pedidoTodo && <em className="jbs-alt-escopo">pedido todo</em>}
        </span>
        {item.antes !== undefined && item.depois !== undefined && (
          <span className="jbs-alt-troca">
            {item.antes ? (
              <s className="jbs-alt-antes" title="Como está no pedido feito">
                {item.antes}
              </s>
            ) : (
              <span className="jbs-alt-vazio">não informado no pedido</span>
            )}
            <ArrowRight size={14} aria-label="passou para" />
            <strong className="jbs-alt-depois" title="Como veio no PDF novo">
              {item.depois}
            </strong>
          </span>
        )}
        {item.lista && (
          <ul className="jbs-alt-chips">
            {item.lista.map((detalhe) => (
              <li key={detalhe}>{detalhe}</li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

function CartaoAlteracao({
  alteracao: { numero, itens },
  aoAtualizar,
}: {
  alteracao: AlteracaoPedido;
  aoAtualizar?: Atualizar;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);
  const doPedidoTodo = itens.filter((item) => item.pedidoTodo);
  const temOutros = itens.length > doPedidoTodo.length;
  const atualizar = async (pedidoTodo: boolean) => {
    if (!aoAtualizar) return;
    if (pedidoTodo) {
      const mudancas = doPedidoTodo.map((item) => `${item.rotulo}: ${item.antes} → ${item.depois}`).join('\n');
      if (!window.confirm(`O pedido ${numero} também tem entregas de outra instrução. Mudar para o pedido todo?\n\n${mudancas}`)) return;
    }
    setOcupado(true);
    setResultado(null);
    try {
      setResultado({ ok: true, texto: await aoAtualizar(numero, pedidoTodo) });
    } catch (causa) {
      setResultado({ ok: false, texto: causa instanceof Error ? causa.message : 'não consegui atualizar o pedido' });
    } finally {
      setOcupado(false);
    }
  };
  return (
    <section className="jbs-alt-cartao" aria-label={`Mudanças no pedido ${numero}`}>
      <header>
        <TriangleAlert size={17} aria-hidden="true" />
        <div>
          <strong>Atualize o pedido nº {numero}</strong>
          <small>{itens.length === 1 ? 'A JBS mudou 1 coisa' : `A JBS mudou ${itens.length} coisas`} desde que ele foi feito</small>
        </div>
        {aoAtualizar && (
          <span className="jbs-alt-acoes">
            {temOutros && (
              <button type="button" className="btn small" disabled={ocupado} onClick={() => void atualizar(false)}>
                <RefreshCw size={14} aria-hidden="true" /> {ocupado ? 'Atualizando…' : 'Atualizar o pedido'}
              </button>
            )}
            {doPedidoTodo.length > 0 && (
              <button type="button" className={temOutros ? 'btn ghost small' : 'btn small'} disabled={ocupado} onClick={() => void atualizar(true)}>
                <CalendarClock size={14} aria-hidden="true" /> {ocupado && !temOutros ? 'Atualizando…' : 'Mudar o pedido todo'}
              </button>
            )}
          </span>
        )}
      </header>
      <ul>
        {itens.map((item) => (
          <LinhaAlteracao key={`${item.tipo}-${item.antes}-${item.depois}`} item={item} />
        ))}
      </ul>
      {resultado && (
        <p className={resultado.ok ? 'jbs-alt-resultado ok' : 'jbs-alt-resultado erro'} role={resultado.ok ? 'status' : 'alert'}>
          {resultado.texto}
        </p>
      )}
    </section>
  );
}

/** Um cartão por pedido já feito que não bate mais com a JBS: o que mudou, do jeito de antes → depois. */
export function PainelAlteracoes({
  alteracoes,
  aoAtualizar,
}: {
  alteracoes: AlteracaoPedido[];
  aoAtualizar?: Atualizar;
}) {
  return (
    <div className="jbs-alteracoes" role="alert">
      {alteracoes.map((alteracao) => (
        <CartaoAlteracao key={alteracao.numero} alteracao={alteracao} aoAtualizar={aoAtualizar} />
      ))}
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
  const { ignoradas, outros } = separarAvisos(avisos);
  return (
    <>
      {outros.length > 0 && (
        <ul className="jbs-avisos">
          {outros.map((aviso) => (
            <li key={aviso}>
              <TriangleAlert size={15} aria-hidden="true" />
              <span>{aviso}</span>
            </li>
          ))}
        </ul>
      )}
      {ignoradas.length > 0 && (
        <div className="jbs-ignoradas">
          <span>{ignoradas.length === 1 ? 'Fora da caixaria' : `${ignoradas.length} fora da caixaria`}</span>
          {ignoradas.map((i) => (
            <span key={`${i.instrucao}-${i.instFilial}`} className="jbs-ignorada" title={`Inst. Filial ${i.instFilial}`}>
              <b>{i.categoria}</b> {i.instrucao}
            </span>
          ))}
        </div>
      )}
    </>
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
