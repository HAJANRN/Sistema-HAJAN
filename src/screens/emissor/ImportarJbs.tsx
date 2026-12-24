import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject } from 'react';
import { api } from '../../api';
import type { Acao } from '../../emissor/estado';
import type { BaseEmissor, GrupoJbs, PedidoJbs, RelatorioJbs } from '../../emissor/tipos';
import { GruposRelatorio } from './GruposRelatorio';
import { Instrucoes, TabelaInstrucoes, type Enviada } from './InstrucoesFechadas';
import { ContagemStatus } from './jbsComum';
import { SolicitarInstrucoes } from './SolicitarInstrucoes';

export type AbaCaixaria = 'grupos' | 'email' | 'instrucoes' | 'digitar' | 'vendas';

/** O que sobrevive ao "Novo pedido": o PDF lido e o que o usuário escolheu sobre ele. */
export interface MemoriaDoRelatorio {
  pdf: File | null;
  /** Grupo aberto. */
  rotulo: string;
  /** Instruções marcadas ou desmarcadas à mão no e-mail. */
  escolhas: Record<string, boolean>;
}

export const memoriaVazia = (): MemoriaDoRelatorio => ({ pdf: null, rotulo: '', escolhas: {} });

interface Props {
  aba: AbaCaixaria;
  dispatch: Dispatch<Acao>;
  base: BaseEmissor;
  /** Fica fora do formulário. */
  memoria: MutableRefObject<MemoriaDoRelatorio>;
  /** Sobe a cada pedido gerado: o relatório é relido para a situação dos grupos ficar em dia. */
  pedidosGerados: number;
  onCarregado: (mensagem: string) => void;
  /** Pedidos gerados em lote na aba de instruções. */
  onGerados: (numeros: string[]) => void;
  /** Instruções fechadas já carregadas (sobrevivem ao "Novo pedido"). */
  quadrosRef: MutableRefObject<Enviada[]>;
}

/** As abas da Caixaria que vêm dos PDFs da JBS. Ficam montadas: trocar de aba não perde nada. */
export function ImportarJbs({ aba, dispatch, base, memoria, quadrosRef, pedidosGerados, onCarregado, onGerados }: Props) {
  const [relatorio, setRelatorio] = useState<RelatorioJbs | null>(null);
  const [arquivo, setArquivo] = useState('');
  // muda a cada leitura: o grupo aberto volta a pedir a confirmação
  const [leitura, setLeitura] = useState(0);
  // muda a cada PDF escolhido: limpa a busca
  const [escolha, setEscolha] = useState(0);
  const [indice, setIndice] = useState(0);
  const [escolhas, setEscolhas] = useState(() => memoria.current.escolhas);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Ler um relatório atualiza a lista guardada que a aba de instruções mostra.
  const [versaoLista, setVersaoLista] = useState(0);
  // só a leitura mais nova vale: a resposta de uma anterior que chegue depois é descartada
  const ultima = useRef(0);

  /** Lê o PDF guardado na memória; `anterior` volta a valer se a leitura de um PDF novo falhar. */
  const ler = useCallback(
    async (anterior?: MemoriaDoRelatorio) => {
      const pdf = memoria.current.pdf;
      if (!pdf) return;
      const vez = ++ultima.current;
      setOcupado(true);
      setErro(null);
      try {
        const lido = await api.emissorJbsRelatorio(pdf);
        if (vez !== ultima.current) return;
        const aberto = Math.max(0, lido.grupos.findIndex((g) => g.rotulo === memoria.current.rotulo));
        memoria.current.rotulo = lido.grupos[aberto]?.rotulo ?? '';
        setRelatorio(lido);
        setArquivo(pdf.name);
        setIndice(aberto);
        setLeitura((n) => n + 1);
        setVersaoLista((n) => n + 1);
      } catch (cause) {
        if (vez !== ultima.current) return;
        if (anterior) {
          memoria.current = anterior;
          setEscolhas(anterior.escolhas);
        }
        setErro(cause instanceof Error ? cause.message : 'não consegui ler o PDF');
      } finally {
        if (vez === ultima.current) setOcupado(false);
      }
    },
    [memoria],
  );

  useEffect(() => {
    void ler();
  }, [ler, pedidosGerados]);

  const [atualizado, setAtualizado] = useState<{ rotulo: string; texto: string } | null>(null);
  const atualizarPedido = async (grupo: GrupoJbs, numero: string, pedidoTodo?: boolean): Promise<string> => {
    const pdf = memoria.current.pdf;
    if (!pdf) throw new Error('escolha o relatório de novo para atualizar o pedido');
    const resultado = await api.emissorJbsAtualizarPelaCarga(numero, pdf, grupo.rotulo, pedidoTodo);
    const feitas = [...new Set(resultado.trocas.map((t) => t.campo))];
    const resumo = feitas.length
      ? `Pedido ${resultado.numero} atualizado: ${feitas.join(', ')}.`
      : `Pedido ${resultado.numero} já estava igual ao relatório.`;
    const texto = [resumo, ...resultado.avisos].join(' ');
    setAtualizado({ rotulo: grupo.rotulo, texto });
    void ler();
    return texto;
  };

  const escolherPdf = (pdf: File) => {
    setAtualizado(null);
    const anterior = memoria.current;
    memoria.current = { ...memoriaVazia(), pdf };
    setEscolhas({});
    setEscolha((n) => n + 1);
    void ler(anterior);
  };

  const abrirGrupo = (novo: number) => {
    memoria.current.rotulo = relatorio?.grupos[novo]?.rotulo ?? '';
    setIndice(novo);
  };

  const mudarEscolhas = (novas: Record<string, boolean>) => {
    memoria.current.escolhas = novas;
    setEscolhas(novas);
  };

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
          key={escolha}
          relatorio={relatorio}
          arquivo={arquivo}
          leitura={leitura}
          indice={indice}
          ocupado={ocupado}
          erro={erro}
          onArquivo={escolherPdf}
          onEscolher={abrirGrupo}
          onCarregar={carregar}
          aoAtualizar={atualizarPedido}
          atualizado={atualizado}
        />
      </section>

      <section className="card emissor-jbs" hidden={aba !== 'email'}>
        {!relatorio?.instrucoes.length ? (
          <p className="hint">
            {relatorio
              ? 'Nenhum pedido CHQ, CXS ou SPG de Operação 3 ou 9 tem instrução neste PDF.'
              : 'Leia o relatório “Pedido Comercial” na aba “Grupos do relatório”.'}
          </p>
        ) : (
          <>
            <SolicitarInstrucoes instrucoes={relatorio.instrucoes} escolhas={escolhas} onEscolhas={mudarEscolhas} />
            {relatorio.salvas > 0 && (
              <p className="hint">
                {relatorio.salvas} instrução(ões) guardada(s) na lista. Envie o PDF de cada instrução em “Instruções
                fechadas” para montar o pedido.
              </p>
            )}
            <details className="jbs-detalhes">
              <summary>Instruções CHQ, CXS e SPG · Operação 3 e 9 ({relatorio.instrucoes.length})</summary>
              <ContagemStatus statuses={relatorio.instrucoes.map((i) => i.status)} />
              <TabelaInstrucoes instrucoes={relatorio.instrucoes} />
            </details>
          </>
        )}
      </section>

      <section className="card emissor-jbs" hidden={aba !== 'instrucoes'}>
        <Instrucoes onCarregar={carregar} versaoLista={versaoLista} pedidosGerados={pedidosGerados} quadrosRef={quadrosRef} base={base} onGerados={onGerados} />
      </section>
    </>
  );
}
