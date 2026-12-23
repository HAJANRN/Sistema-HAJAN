import { esquecerCorrecoes, ListaDoQueMudou } from '../SeloCorrigido';
import { useState } from 'react';
import { api, type EmissaoResultado } from '../../api';
import { paraPayloadApi, pedidoDe } from '../../emissor/estado';
import type { Estado } from '../../emissor/estado';
import { problemasDoPedido } from '../../emissor/validacao';
import { EmailCarro } from './EmailCarro';

interface Props {
  estado: Estado;
  /** Número aberto pelo "Corrigir pedido": gerar com ele substitui. */
  corrigindo?: string | null;
  /** Relê a base e reinicia o formulário; devolve o motivo quando não conseguiu. */
  onNovo: (numeroEmitido: string) => Promise<string | null>;
  /** Pedido gravado (novo ou substituído). */
  onGerado?: () => void;
}

/** Começo da mensagem do servidor quando a instrução já tem pedido (`server/emissor/emissorPedidos.js`). */
const AVISO_INSTRUCAO_JA_TEM_PEDIDO = 'a instrução já tem o pedido nº';
/** Começo da mensagem quando há cartão da mesma unidade sem instrução ligada (pode ser a mesma carga). */
const AVISO_CARTAO_PARECIDO = 'há pedido(s) da mesma unidade sem instrução ligada';
const pedeConfirmacao = (mensagem: string) =>
  mensagem.startsWith(AVISO_INSTRUCAO_JA_TEM_PEDIDO) || mensagem.startsWith(AVISO_CARTAO_PARECIDO);

export function GerarPedido({ estado, corrigindo = null, onNovo, onGerado }: Props) {
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<EmissaoResultado | null>(null);
  // número do último pedido gerado nesta tela: gerar de novo com ele é substituir
  const [emitido, setEmitido] = useState<string | null>(null);
  // Falha só do "Novo pedido": o pedido emitido continua na tela, com o PDF dele.
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [novoBusy, setNovoBusy] = useState(false);

  const gerar = async () => {
    if (busy) return;
    const problemas = problemasDoPedido(estado);
    if (problemas.length > 0) {
      setErro(problemas.join(' · '));
      return;
    }
    const numero = estado.dados.numero.trim();
    const confirmar = () =>
      window.confirm(`O pedido ${numero} já foi gerado. Substituir pelo que está na tela agora? O PDF antigo sai do sistema (cópias já salvas no S: continuam lá).`);
    let substituir = numero === emitido || numero === corrigindo;
    let emitirMesmoAssim = false;
    if (substituir && !confirmar()) return;
    setBusy(true);
    setErro(null);
    const emitir = () =>
      api.emitirPedido({
        ...paraPayloadApi(pedidoDe(estado)),
        ...(substituir ? { substituir } : {}),
        ...(emitirMesmoAssim ? { emitirMesmoAssim } : {}),
      });
    try {
      let resposta: EmissaoResultado;
      try {
        resposta = await emitir();
      } catch (cause) {
        const mensagem = cause instanceof Error ? cause.message : '';
        if (pedeConfirmacao(mensagem)) {
          // a instrução já tem pedido, ou há um cartão parecido sem instrução: só emite outro se o operador confirmar
          if (!window.confirm(`${mensagem}. Emitir outro mesmo assim?`)) return;
          emitirMesmoAssim = true;
          resposta = await emitir();
        } else {
          // número usado por um pedido anterior (clonado, ou gerado em outra máquina)
          if (substituir || !mensagem.startsWith('já existe o pedido') || !confirmar()) throw cause;
          substituir = true;
          resposta = await emitir();
        }
      }
      if (resposta.correcao) esquecerCorrecoes();
      setResultado(resposta);
      setEmitido(numero);
      onGerado?.();
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui gerar o pedido');
    } finally {
      setBusy(false);
    }
  };

  /**
   * Novo pedido só abre depois de reler a base: o número do pedido anterior não pode
   * ser reaproveitado. Se a releitura falhar, o formulário (e o resultado emitido)
   * continua na tela e o motivo aparece junto do PDF.
   */
  const novo = async () => {
    if (novoBusy) return;
    setNovoBusy(true);
    setErroNovo(null);
    try {
      const falha = await onNovo(estado.dados.numero);
      // No sucesso o formulário é remontado com outra key e este cartão sai da tela.
      if (falha) setErroNovo(falha);
    } finally {
      setNovoBusy(false);
    }
  };

  return (
    <section className="card emissor-gerar">
      <h2>Gerar pedido</h2>
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
      {resultado ? (
        <div className="emissor-resultado">
          <p>
            Pedido <strong>{emitido}</strong> gerado. Baixe o PDF:{' '}
            <a href={resultado.download} target="_blank" rel="noreferrer">
              {resultado.arquivo}
            </a>
          </p>
          {resultado.correcao && (
            <div role="status">
              <p>
                <strong>✔ Pedido corrigido.</strong> {resultado.correcao.cartao && 'Cartão em Cargas atualizado.'}
              </p>
              <ListaDoQueMudou correcao={resultado.correcao} />
            </div>
          )}
          <p className="hint">
            {resultado.pedido.registradoNoHistorico
              ? 'Histórico atualizado — confira em Histórico de pedidos e em Cargas.'
              : 'Histórico não registrado (pedido sem PÇS nem CXS).'}{' '}
            Gravado em: {resultado.salvoEm.join(', ') || '—'}
          </p>
          {resultado.avisos.map((aviso) => (
            <p className="hint" key={aviso}>
              {aviso}
            </p>
          ))}
          {erroNovo && (
            <p className="alert" role="alert">
              {erroNovo}
            </p>
          )}
          <div className="emissor-acoes">
            <a className="btn ghost" href={resultado.download} target="_blank" rel="noreferrer">
              Abrir PDF
            </a>
            <button type="button" className="btn ghost" onClick={() => void gerar()} disabled={busy}>
              {busy ? 'Gerando…' : estado.dados.numero.trim() === emitido ? 'Substituir pedido' : 'Gerar com o novo número'}
            </button>
            <button type="button" className="btn" onClick={() => void novo()} disabled={novoBusy}>
              {novoBusy ? 'Abrindo…' : 'Novo pedido'}
            </button>
          </div>
          {/PÇS/.test(resultado.pedido.categorias) && (
            <EmailCarro
              dados={{
                numero: estado.dados.numero,
                categorias: resultado.pedido.categorias,
                arquivo: resultado.arquivo,
                dataEmbarque: estado.dados.dataEmbarque,
                veiculo: resultado.pedido.veiculo,
                entregas: resultado.pedido.entregas,
                sigla: estado.dados.unidade,
                previsao: resultado.pedido.previsao,
              }}
            />
          )}
        </div>
      ) : (
        <div className="emissor-acoes">
          <button type="button" className="btn" onClick={() => void gerar()} disabled={busy}>
            {busy ? 'Gerando…' : 'Gerar pedido e PDF'}
          </button>
        </div>
      )}
    </section>
  );
}
