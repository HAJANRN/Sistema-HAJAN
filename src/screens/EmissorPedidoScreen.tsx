import { useCallback, useEffect, useReducer, useRef, useState, type MutableRefObject } from 'react';
import { api, type CadastroDoPedido } from '../api';
import { estadoInicial, reduzir, unidadeDaRota } from '../emissor/estado';
import { mudancasDaBase, usaNoPedido } from '../emissor/baseViva';
import type { BaseEmissor, PedidoDaMontagem } from '../emissor/tipos';
import { Clonagem } from './emissor/Clonagem';
import { DadosGerais } from './emissor/DadosGerais';
import { ListaDeEntregas } from './emissor/ListaDeEntregas';
import { GerarPedido } from './emissor/GerarPedido';
import { ImportarHistorico } from './ImportarHistorico';
import { ImportarJbs, memoriaVazia, type AbaCaixaria, type MemoriaDoRelatorio } from './emissor/ImportarJbs';
import type { Enviada } from './emissor/InstrucoesFechadas';
import { PainelCredito } from './emissor/PainelCredito';
import { ResumoCarga } from './emissor/ResumoCarga';
import { VendasRegistradas } from './vendas/VendasRegistradas';

const ABAS_CAIXARIA: [AbaCaixaria, string][] = [
  ['grupos', 'Grupos do relatório'],
  ['email', 'E-mail de instruções'],
  ['instrucoes', 'Instruções fechadas'],
  ['digitar', 'Digitar pedido'],
  ['vendas', 'Vendas registradas'],
];

/** De quanto em quanto tempo a tela aberta pergunta se o cadastro mudou. */
const INTERVALO_BASE_MS = 20_000;

interface Props {
  /** Carga fechada na Montagem PÇS: entra no formulário uma vez e o App a descarta. */
  montagem?: PedidoDaMontagem | null;
  onMontagemAplicada?: () => void;
  /** Tela Caixaria: o mesmo formulário, com a importação dos pedidos JBS em cima. */
  caixaria?: boolean;
  /** Pedido escolhido no Histórico para corrigir: abre preenchido e o App o descarta. */
  correcao?: CorrecaoAlvo | null;
  onCorrecaoAplicada?: () => void;
}

export interface CorrecaoAlvo {
  numero: string;
  tipo: string;
}

export function EmissorPedidoScreen({ montagem = null, onMontagemAplicada, caixaria = false, correcao = null, onCorrecaoAplicada }: Props = {}) {
  const [base, setBase] = useState<BaseEmissor | null>(null);
  const [chave, setChave] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const memoria = useRef(memoriaVazia());
  // como a memória: fica acima da chave do formulário, para "Novo pedido" não apagar os quadros
  const quadros = useRef<Enviada[]>([]);

  // O StrictMode roda o efeito duas vezes: o cleanup aborta a primeira carga em
  // vez de deixá-la competir com a segunda (e de responder depois da desmontagem).
  useEffect(() => {
    const controle = new AbortController();
    setErro(null);
    api
      .emissorBase(controle.signal)
      .then((dados) => {
        if (!controle.signal.aborted) setBase(dados);
      })
      .catch((cause) => {
        if (controle.signal.aborted) return;
        setErro(cause instanceof Error ? cause.message : 'sem resposta do servidor');
      });
    return () => controle.abort();
  }, [tentativa]);

  const carregar = useCallback(() => setTentativa((n) => n + 1), []);

  /**
   * "Novo pedido" relê a base antes de reabrir o formulário: o número sugerido é o
   * maior do histórico + 1, que mudou com a emissão. Reaproveitar o número antigo faria
   * o INSERT OR REPLACE do servidor sobrescrever histórico, clone e PDF do pedido
   * recém-emitido. Se a releitura falhar, o resultado na tela é mantido e o motivo é
   * devolvido para o cartão de geração — o operador tenta de novo com o mesmo botão.
   */
  const iniciarNovo = useCallback(async (numeroEmitido: string): Promise<string | null> => {
    try {
      const dados = await api.emissorBase();
      // Pedido sem PÇS/CXS não entra no histórico, então MAX(numero) não avança: sem
      // este piso o próximo pedido nasceria com o mesmo número e apagaria o clone.
      const sugerido = Math.max(
        Number(dados.proximoNumero) || 0,
        (Number(numeroEmitido) || 0) + 1,
      );
      setBase({ ...dados, proximoNumero: String(sugerido) });
      setChave((n) => n + 1);
      return null;
    } catch (cause) {
      const motivo = cause instanceof Error ? cause.message : 'sem resposta do servidor';
      return `O pedido ${numeroEmitido} já foi emitido e gravado, mas não consegui reler a base para o próximo número (${motivo}). Clique em "Novo pedido" de novo.`;
    }
  }, []);

  if (erro) {
    return (
      <section className="emissor-screen">
        <p className="alert">
          {erro}{' '}
          <button type="button" className="btn ghost small" onClick={carregar}>
            Tentar de novo
          </button>
        </p>
      </section>
    );
  }

  if (!base) {
    return (
      <section className="emissor-screen">
        <p className="panel-sub">Carregando clientes, produtos e unidades…</p>
      </section>
    );
  }

  return (
    <Formulario key={chave} base={base} onBase={setBase} onNovo={iniciarNovo} montagem={montagem} onMontagemAplicada={onMontagemAplicada} caixaria={caixaria} memoria={memoria} quadros={quadros} correcao={correcao} onCorrecaoAplicada={onCorrecaoAplicada} />
  );
}

/** ISO → dd/mm/aaaa, o formato de data do payload de clone. */
const isoParaBr = (iso: string | null | undefined) => {
  const achado = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return achado ? `${achado[3]}/${achado[2]}/${achado[1]}` : '';
};

function Formulario({
  base,
  onBase,
  onNovo,
  montagem,
  onMontagemAplicada,
  caixaria,
  memoria,
  quadros,
  correcao,
  onCorrecaoAplicada,
}: {
  correcao: CorrecaoAlvo | null;
  onCorrecaoAplicada?: () => void;
  memoria: MutableRefObject<MemoriaDoRelatorio>;
  quadros: MutableRefObject<Enviada[]>;
  caixaria: boolean;
  montagem: PedidoDaMontagem | null;
  onMontagemAplicada?: () => void;
  base: BaseEmissor;
  /** Cadastro alterado: a base nova vale sem reabrir o formulário (o número sugerido não muda). */
  onBase: (base: BaseEmissor) => void;
  onNovo: (numeroEmitido: string) => Promise<string | null>;
}) {
  const [estado, dispatch] = useReducer(reduzir, base, estadoInicial);
  const [daMontagem, setDaMontagem] = useState<string | null>(null);
  const aplicada = useRef(false);
  const [aba, setAba] = useState<AbaCaixaria>('grupos');
  const [carregado, setCarregado] = useState<string | null>(null);
  const [pedidosGerados, setPedidosGerados] = useState(0);
  const [corrigindo, setCorrigindo] = useState<string | null>(null);

  useEffect(() => {
    if (!correcao) return;
    let vivo = true;
    const { numero, tipo } = correcao;
    setCarregado(`Abrindo o pedido ${numero}…`);
    api
      .emissorClone(numero, tipo)
      .then((r) => {
        if (!vivo) return;
        if (!r.encontrado || !r.payload) {
          setCarregado(`Não encontrei os dados do pedido ${numero} (${tipo}) para corrigir.`);
        } else {
          dispatch({ tipo: 'aplicarCorrecao', payload: r.payload, base });
          dispatch({ tipo: 'campo', campo: 'numero', valor: numero });
          setCorrigindo(numero);
          setAba('digitar');
          setCarregado(`Corrigindo o pedido ${numero} (${tipo}): mude o que estiver errado e gere com o mesmo número.`);
        }
        onCorrecaoAplicada?.();
      })
      .catch((causa) => {
        if (vivo) setCarregado(causa instanceof Error ? causa.message : `Não consegui abrir o pedido ${numero}.`);
      });
    return () => {
      vivo = false;
    };
  }, [correcao, base, onCorrecaoAplicada]);
  const digitando = !caixaria || aba === 'digitar';

  const cadastroAlterado = useCallback(
    async (entidade: 'cliente' | 'produto', depois: CadastroDoPedido, antes: CadastroDoPedido) => {
      const mudou = Object.fromEntries(Object.entries(depois).filter(([campo, valor]) => antes[campo] !== valor));
      try {
        const nova = { ...(await api.emissorBase()), proximoNumero: base.proximoNumero };
        onBase(nova);
        dispatch({ tipo: 'cadastroAlterado', base: nova, entidade, codigo: depois.codigo, mudou, antes });
      } catch {
        dispatch({ tipo: 'aviso', texto: 'Cadastro salvo, mas não consegui reler a lista: recarregue a página.' });
      }
    },
    [base.proximoNumero, onBase],
  );

  // Cadastro alterado por qualquer pessoa: relê a base sozinho e leva a mudança ao pedido em digitação.
  const baseAtual = useRef(base);
  baseAtual.current = base;
  const estadoAtual = useRef(estado);
  estadoAtual.current = estado;
  useEffect(() => {
    let lendo = false;
    const verificar = async () => {
      if (lendo || document.visibilityState !== 'visible') return;
      lendo = true;
      try {
        const { versao } = await api.emissorBaseVersao();
        if (!versao || versao === baseAtual.current.versao) return;
        const nova = { ...(await api.emissorBase()), proximoNumero: baseAtual.current.proximoNumero };
        const mudancas = mudancasDaBase(baseAtual.current, nova);
        onBase(nova);
        if (!mudancas.length) dispatch({ tipo: 'cadastroAlterado', base: nova, entidade: 'cliente', codigo: '', mudou: {} });
        for (const m of mudancas) {
          dispatch({ tipo: 'cadastroAlterado', base: nova, entidade: m.entidade, codigo: m.codigo, mudou: m.mudou, antes: m.antes });
        }
        if (mudancas.some((m) => usaNoPedido(estadoAtual.current, m))) {
          dispatch({ tipo: 'aviso', texto: 'Cadastro atualizado por outra pessoa: o pedido em digitação já está com os dados novos.' });
        }
      } catch {
        // sem resposta agora: tenta de novo no próximo ciclo
      } finally {
        lendo = false;
      }
    };
    const relogio = window.setInterval(() => void verificar(), INTERVALO_BASE_MS);
    return () => window.clearInterval(relogio);
  }, [onBase]);

  // A carga da montagem entra como um clone: número, A/C, local e unidade continuam os do
  // formulário (próximo número da série); entregas, produtos, preços e datas vêm da montagem.
  useEffect(() => {
    if (!montagem || aplicada.current) return;
    aplicada.current = true;
    const dados = estado.dados;
    dispatch({
      tipo: 'aplicarClone',
      base,
      payload: {
        numero: montagem.numero || dados.numero,
        atencao: dados.atencao,
        local: dados.local,
        unidade: unidadeDaRota(base.unidades, montagem.rota) ?? dados.unidade,
        observacao: dados.observacao,
        data_pedido: isoParaBr(dados.dataEmissao),
        data_embarque: isoParaBr(montagem.data_embarque) || isoParaBr(dados.dataEmbarque),
        data_entrega: isoParaBr(montagem.data_entrega) || isoParaBr(dados.dataEntrega),
        entregas: montagem.entregas,
      },
    });
    setDaMontagem(
      montagem.numero
        ? `Carga da montagem "${montagem.titulo}" carregada como PÇS nº ${montagem.numero}, na sequência do acompanhamento de cargas, com as entregas na ordem da carreta.`
        : `Carga da montagem "${montagem.titulo}" carregada, com as entregas na ordem da carreta.`,
    );
    onMontagemAplicada?.();
  }, [montagem, base, estado.dados, onMontagemAplicada]);

  // o formulário pode estar sugerindo um número que o lote acabou de usar
  const aposLote = useCallback(
    async (numeros: string[]) => {
      setPedidosGerados((n) => n + 1);
      if (!numeros.map(Number).includes(Number(estadoAtual.current.dados.numero))) return;
      try {
        const nova = await api.emissorBase();
        const livre = String(Math.max(Number(nova.proximoNumero) || 0, ...numeros.map((n) => Number(n) + 1)));
        onBase({ ...nova, proximoNumero: livre });
        dispatch({ tipo: 'campo', campo: 'numero', valor: livre });
        dispatch({
          tipo: 'aviso',
          texto: `O número do formulário saiu no lote e passou a ${livre}. Confira se o que está digitado não é um dos pedidos gerados.`,
        });
      } catch {
        dispatch({ tipo: 'aviso', texto: 'Confira o número do pedido digitado: ele já foi usado no lote.' });
      }
    },
    [onBase],
  );

  return (
    <section className="emissor-screen">
      <header className="emissor-cabecalho">
        <div>
          <span className="eyebrow">Digitação de pedidos</span>
          <h1>{caixaria ? 'Caixaria' : 'Revisor de pedidos'}</h1>
        </div>
        {digitando && <ResumoCarga estado={estado} />}
      </header>

      <datalist id="destinos-pedido">
        {base.destinos.map((destino) => (
          <option key={destino} value={destino} />
        ))}
      </datalist>

      {daMontagem && (
        <p className="cad-aviso">
          {daMontagem} Confira número, unidade e datas e clique em Gerar pedido para gravar e tirar o PDF.
        </p>
      )}

      {caixaria && (
        <>
          <div className="segmented cx-abas" role="tablist" aria-label="Partes da Caixaria">
            {ABAS_CAIXARIA.map(([id, rotulo]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={aba === id}
                className={aba === id ? 'active' : ''}
                onClick={() => setAba(id)}
              >
                {rotulo}
              </button>
            ))}
          </div>
          <ImportarJbs
            aba={aba}
            dispatch={dispatch}
            base={base}
            memoria={memoria}
            quadrosRef={quadros}
            pedidosGerados={pedidosGerados}
            onGerados={(numeros) => void aposLote(numeros)}
            onCarregado={(mensagem) => {
              setCarregado(mensagem);
              setAba('digitar');
              window.scrollTo({ top: 0 });
            }}
          />
        </>
      )}

      {caixaria && (
        <div hidden={aba !== 'vendas'}>
          <VendasRegistradas ativa={aba === 'vendas'} base={base} />
        </div>
      )}

      <div className="cx-digitar" hidden={!digitando}>
        {carregado && (
          <p className="jbs-carregado" role="status">
            {carregado}
          </p>
        )}
        <Clonagem dispatch={dispatch} base={base} />
        {caixaria && <ImportarHistorico />}
        <DadosGerais estado={estado} dispatch={dispatch} base={base} />

        <div className="emissor-entregas">
          <ListaDeEntregas estado={estado} base={base} dispatch={dispatch} onCadastro={cadastroAlterado} />
        </div>

        <div className="emissor-acoes">
          <button type="button" className="btn ghost" onClick={() => dispatch({ tipo: 'novaEntrega' })}>
            + Entrega
          </button>
        </div>

        <div className="emissor-lateral">
          <PainelCredito estado={estado} base={base} />
        </div>

        <GerarPedido estado={estado} corrigindo={corrigindo} onNovo={onNovo} onGerado={() => setPedidosGerados((n) => n + 1)} />
      </div>
    </section>
  );
}
