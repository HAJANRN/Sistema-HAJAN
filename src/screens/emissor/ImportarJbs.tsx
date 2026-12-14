import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject } from 'react';
import { api } from '../../api';
import type { Acao } from '../../emissor/estado';
import type { BaseEmissor, PedidoJbs, RelatorioJbs } from '../../emissor/tipos';
import { GruposRelatorio } from './GruposRelatorio';
import { Instrucoes, TabelaInstrucoes } from './InstrucoesFechadas';
import { ContagemStatus } from './jbsComum';
import { SolicitarInstrucoes } from './SolicitarInstrucoes';

export type AbaCaixaria = 'grupos' | 'email' | 'instrucoes' | 'digitar';

interface Props {
  aba: AbaCaixaria;
  dispatch: Dispatch<Acao>;
  base: BaseEmissor;
  /** O PDF lido: fica fora do formulário para sobreviver ao "Novo pedido". */
  relatorioLido: MutableRefObject<File | null>;
  /** Sobe a cada pedido gerado: o relatório é relido para a situação dos grupos ficar em dia. */
  pedidosGerados: number;
  onCarregado: (mensagem: string) => void;
}

/** As abas da Caixaria que vêm dos PDFs da JBS. Ficam montadas: trocar de aba não perde nada. */
export function ImportarJbs({ aba, dispatch, base, relatorioLido, pedidosGerados, onCarregado }: Props) {
  const [relatorio, setRelatorio] = useState<RelatorioJbs | null>(null);
  const [arquivo, setArquivo] = useState('');
  // muda a cada PDF escolhido: o mesmo nome de arquivo pode trazer outro relatório
  const [leitura, setLeitura] = useState(0);
  const [indice, setIndice] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Ler um relatório atualiza a lista guardada que a aba de instruções mostra.
  const [versaoLista, setVersaoLista] = useState(0);
  const rotuloAberto = useRef('');
  rotuloAberto.current = relatorio?.grupos[indice]?.rotulo ?? '';

  const ler = useCallback(
    async (pdf: File, novo: boolean) => {
      setOcupado(true);
      setErro(null);
      try {
        const lido = await api.emissorJbsRelatorio(pdf);
        relatorioLido.current = pdf;
        setRelatorio(lido);
        setArquivo(pdf.name);
        // releitura mantém o grupo aberto; PDF escolhido começa do primeiro
        setIndice(novo ? 0 : Math.max(0, lido.grupos.findIndex((g) => g.rotulo === rotuloAberto.current)));
        setLeitura((n) => n + 1);
        setVersaoLista((n) => n + 1);
      } catch (cause) {
        setErro(cause instanceof Error ? cause.message : 'não consegui ler o PDF');
      } finally {
        setOcupado(false);
      }
    },
    [relatorioLido],
  );

  useEffect(() => {
    if (relatorioLido.current) void ler(relatorioLido.current, false);
  }, [ler, relatorioLido, pedidosGerados]);

  const carregar = (pedido: PedidoJbs, comNumero: boolean) => {
    dispatch({ tipo: 'aplicarJbs', pedido, comNumero, base });
    onCarregado(
      `${pedido.entregas.length} entrega(s) carregada(s) no formulário${
        comNumero && pedido.numero ? ` com o nº ${pedido.numero}` : ''
      }. Confira cliente, itens, preços e datas e clique em “Gerar pedido”.`,
    );
  };

  return (
    <>
      <section className="card emissor-jbs" hidden={aba !== 'grupos'}>
        <GruposRelatorio
          relatorio={relatorio}
          arquivo={arquivo}
          leitura={leitura}
          indice={indice}
          ocupado={ocupado}
          erro={erro}
          onArquivo={(pdf) => void ler(pdf, true)}
          onEscolher={setIndice}
          onCarregar={carregar}
        />
      </section>

      <section className="card emissor-jbs" hidden={aba !== 'email'}>
        {!relatorio?.instrucoes.length ? (
          <p className="hint">
            {relatorio
              ? 'Nenhum pedido CXS de Operação 3 ou 9 tem instrução neste PDF.'
              : 'Leia o relatório “Pedido Comercial” na aba “Grupos do relatório”.'}
          </p>
        ) : (
          <>
            <SolicitarInstrucoes key={leitura} instrucoes={relatorio.instrucoes} />
            <details className="jbs-detalhes">
              <summary>Instruções CXS · Operação 3 e 9 ({relatorio.instrucoes.length})</summary>
              <ContagemStatus statuses={relatorio.instrucoes.map((i) => i.status)} />
              <TabelaInstrucoes instrucoes={relatorio.instrucoes} />
            </details>
          </>
        )}
      </section>

      <section className="card emissor-jbs" hidden={aba !== 'instrucoes'}>
        <Instrucoes onCarregar={carregar} versaoLista={versaoLista} />
      </section>
    </>
  );
}
