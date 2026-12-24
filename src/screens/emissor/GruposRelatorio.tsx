import { useState } from 'react';
import { formatarMoeda, formatarNumero } from '../../emissor/formato';
import { indicesDaBusca, pesoDoGrupo, placasDoGrupo, resumoDosGrupos } from '../../emissor/grupos';
import type { GrupoJbs, PedidoJbs, RelatorioJbs } from '../../emissor/tipos';
import { Avisos, BotoesCarregar, CampoPdf, FaixaStatus, SeloStatus } from './jbsComum';

interface Props {
  relatorio: RelatorioJbs | null;
  arquivo: string;
  leitura: number;
  indice: number;
  ocupado: boolean;
  erro: string | null;
  onArquivo: (arquivo: File) => void;
  onEscolher: (indice: number) => void;
  onCarregar: (pedido: PedidoJbs, comNumero: boolean) => void;
  /** Leva ao pedido feito o que a carga do relatório trouxe de novo. */
  aoAtualizar: (grupo: GrupoJbs, numero: string, pedidoTodo?: boolean) => Promise<string>;
  /** Resumo da última atualização, que continua na tela depois de reler o relatório. */
  atualizado: { rotulo: string; texto: string } | null;
}

/** O relatório lido: os grupos à esquerda, o escolhido à direita. */
export function GruposRelatorio(props: Props) {
  const { relatorio, arquivo, leitura, indice, ocupado, erro, onArquivo, onEscolher, onCarregar, aoAtualizar, atualizado } = props;
  const [busca, setBusca] = useState('');
  const grupos = relatorio?.grupos ?? [];
  const grupo = grupos[indice];
  const resumo = resumoDosGrupos(grupos);
  const visiveis = indicesDaBusca(grupos, busca);

  return (
    <div className="jbs-etapa">
      <CampoPdf
        rotulo="Escolher o relatório “Pedido Comercial” (PDF)"
        ocupado={ocupado}
        onArquivos={([pdf]) => onArquivo(pdf)}
      />
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}

      {relatorio && (
        <>
          <p className="jbs-resumo">
            <strong>{arquivo}</strong> · {relatorio.total} pedido(s) lidos · {relatorio.ignorados.length} ignorado(s)
          </p>
          {relatorio.avisos.map((aviso) => (
            <p key={aviso} className="hint">
              {aviso}
            </p>
          ))}
          {!relatorio.total && <p className="alert">Não encontrei pedidos comerciais JBS neste PDF.</p>}
          {relatorio.total > 0 && !grupos.length && (
            <p className="alert">Li {relatorio.total} pedido(s), mas nenhum grupo CHQ, CXS ou SPG pode ser gerado.</p>
          )}
        </>
      )}

      {grupo && (
        <>
          <dl className="cx-resumo">
            <div>
              <dt>Grupos</dt>
              <dd>{resumo.total}</dd>
            </div>
            <div>
              <dt>Sem pedido</dt>
              <dd>{resumo.semPedido}</dd>
            </div>
            <div>
              <dt>Com pedido</dt>
              <dd>{resumo.comPedido}</dd>
            </div>
            <div>
              <dt>Peso a gerar</dt>
              <dd>{formatarNumero(resumo.pesoAGerar / 1000, 1)} t</dd>
            </div>
          </dl>
          <div className="cx-dois">
            <div className="cx-coluna">
              <input
                type="search"
                className="cx-busca"
                placeholder="Buscar unidade ou Inst. Filial"
                aria-label="Buscar grupo"
                value={busca}
                onChange={(event) => setBusca(event.target.value)}
              />
              <ul className="cx-lista">
                {visiveis.map((i) => (
                  <li key={i}>
                    <Cartao grupo={grupos[i]} escolhido={i === indice} onEscolher={() => onEscolher(i)} />
                  </li>
                ))}
              </ul>
              {!visiveis.length && <p className="hint">Nenhum grupo com “{busca}”.</p>}
            </div>
            <Detalhe
              key={`${leitura}-${indice}`}
              grupo={grupo}
              onCarregar={onCarregar}
              aoAtualizar={aoAtualizar}
              resultado={atualizado?.rotulo === grupo.rotulo ? atualizado.texto : null}
            />
          </div>
        </>
      )}

      {relatorio && relatorio.ignorados.length > 0 && <Ignorados ignorados={relatorio.ignorados} />}
    </div>
  );
}

function Cartao({ grupo, escolhido, onEscolher }: { grupo: GrupoJbs; escolhido: boolean; onEscolher: () => void }) {
  const placas = placasDoGrupo(grupo);
  return (
    <button type="button" className={`cx-item ${escolhido ? 'ativo' : ''}`} aria-pressed={escolhido} onClick={onEscolher}>
      <span className="cx-selos">
        <SeloStatus status={grupo.status} />
        {Boolean(grupo.status.mudancas?.length) && <span className="jbs-selo provavel">Confira mudança</span>}
      </span>
      <strong>
        {grupo.sigla || '?'} · {grupo.entregas.length} entrega(s)
        {grupo.categoria && ` · ${grupo.categoria}`}
      </strong>
      <small>
        {grupo.data_embarque} → {grupo.data_entrega} · Inst. {grupo.instFilial || 'sem inst.'}
      </small>
      <small>
        {formatarNumero(pesoDoGrupo(grupo), 0)} kg · {placas.length ? placas.join(', ') : 'sem placa'}
      </small>
    </button>
  );
}

function Detalhe({
  grupo,
  onCarregar,
  aoAtualizar,
  resultado,
}: {
  grupo: GrupoJbs;
  onCarregar: (p: PedidoJbs, c: boolean) => void;
  aoAtualizar: Props['aoAtualizar'];
  resultado: string | null;
}) {
  const transporte = [...new Set(grupo.entregas.flatMap((e) => [e.transportadora, e.motorista, e.placa]))];
  return (
    <div className="cx-detalhe">
      <h3>
        {grupo.unidade || grupo.sigla} · Inst. Filial {grupo.instFilial || 'sem inst.'}
      </h3>
      <p className="hint">{transporte.filter(Boolean).join(' · ') || 'Sem transporte informado no relatório.'}</p>
      <FaixaStatus status={grupo.status} rotulo="carga" aoAtualizar={(numero, pedidoTodo) => aoAtualizar(grupo, numero, pedidoTodo)} />
      {resultado && (
        <p className="jbs-alt-resultado ok" role="status">
          {resultado}
        </p>
      )}
      <div className="jbs-tabela-wrap">
        <table className="pedidos-table jbs-tabela">
          <thead>
            <tr>
              <th>Entrega</th>
              <th>Cliente</th>
              <th>Itens</th>
              <th className="num">Peso (kg)</th>
              <th className="num">Valor</th>
            </tr>
          </thead>
          <tbody>
            {grupo.linhas.map((linha) => (
              <tr key={`${linha.entrega}-${linha.pedidoJbs}`}>
                <td className="codigo">
                  {linha.entrega}
                  <small>
                    Esc. {linha.escala || '—'} · Op. {linha.operacao ?? '—'}
                  </small>
                  <small>{linha.pedidoJbs}</small>
                </td>
                <td className="jbs-cliente">
                  {linha.cliente}
                  {linha.destino && <small>Destino: {linha.destino}</small>}
                  {linha.situacao && <small>{linha.situacao}</small>}
                </td>
                <td className="jbs-itens">{linha.itens || '—'}</td>
                <td className="num">{formatarNumero(linha.peso, 0)}</td>
                <td className="num">{formatarMoeda(linha.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Avisos avisos={grupo.avisos} />
      <BotoesCarregar pedido={grupo} onCarregar={onCarregar} />
    </div>
  );
}

function Ignorados({ ignorados }: { ignorados: RelatorioJbs['ignorados'] }) {
  return (
    <details className="jbs-detalhes">
      <summary>Pedidos ignorados ({ignorados.length})</summary>
      <div className="jbs-tabela-wrap">
        <table className="pedidos-table jbs-tabela">
          <thead>
            <tr>
              <th>Pedido JBS</th>
              <th>Op.</th>
              <th>Terceiro</th>
              <th>Motivo</th>
            </tr>
          </thead>
          <tbody>
            {ignorados.map((item, i) => (
              <tr key={`${item.pedidoJbs}-${i}`}>
                <td className="codigo">{item.pedidoJbs}</td>
                <td>{item.operacao ?? '—'}</td>
                <td>{item.terceiro}</td>
                <td>{item.motivo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
