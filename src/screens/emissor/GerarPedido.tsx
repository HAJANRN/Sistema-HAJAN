import { useState, useSyncExternalStore } from 'react';
import { api, type EmissaoResultado } from '../../api';
import { ehEsc } from '../../emissor/calculo';
import { paraPayloadApi, pedidoDe } from '../../emissor/estado';
import type { Estado } from '../../emissor/estado';
import { entrar, syncNow, syncSnapshot, subscribeSync } from '../../sync';
import { EmailCarro } from './EmailCarro';

interface Props {
  estado: Estado;
  /** Relê a base e reinicia o formulário; devolve o motivo quando não conseguiu. */
  onNovo: (numeroEmitido: string) => Promise<string | null>;
}

function problemasDoPedido(estado: Estado): string[] {
  const problemas: string[] = [];
  if (!/^\d{1,10}$/.test(estado.dados.numero.trim())) problemas.push('número do pedido inválido');
  if (!estado.dados.dataEmbarque || !estado.dados.dataEntrega) problemas.push('informe embarque e entrega');
  estado.entregas.forEach((entrega, indice) => {
    if (!entrega.cliente.trim()) problemas.push(`entrega ${indice + 1}: escolha o cliente`);
    const esc = ehEsc(entrega.cliente) || ehEsc(entrega.destino);
    if (esc && !(Number(entrega.pesoManual) > 0)) {
      problemas.push(`entrega ${indice + 1}: informe o peso manual`);
    }
    if (!esc) {
      if (entrega.produtos.every((p) => !p.codigo)) problemas.push(`entrega ${indice + 1}: escolha um produto`);
      if (entrega.produtos.some((p) => !(p.qtd >= 1))) problemas.push(`entrega ${indice + 1}: quantidade mínima 1`);
    }
  });
  return problemas;
}

export function GerarPedido({ estado, onNovo }: Props) {
  const sync = useSyncExternalStore(subscribeSync, syncSnapshot);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resultado, setResultado] = useState<EmissaoResultado | null>(null);
  // número do último pedido gerado nesta tela: gerar de novo com ele é substituir
  const [emitido, setEmitido] = useState<string | null>(null);
  // Falha só do "Novo pedido": o pedido emitido continua na tela, com o PDF dele.
  const [erroNovo, setErroNovo] = useState<string | null>(null);
  const [novoBusy, setNovoBusy] = useState(false);

  const liberar = async () => {
    if (!senha || busy) return;
    setBusy(true);
    setErro(null);
    try {
      await entrar(senha);
      await syncNow();
      setSenha('');
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui conferir a senha');
    } finally {
      setBusy(false);
    }
  };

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
    let substituir = numero === emitido;
    if (substituir && !confirmar()) return;
    setBusy(true);
    setErro(null);
    const emitir = () => api.emitirPedido({ ...paraPayloadApi(pedidoDe(estado)), ...(substituir ? { substituir } : {}) });
    try {
      let resposta: EmissaoResultado;
      try {
        resposta = await emitir();
      } catch (cause) {
        // número usado por um pedido anterior (clonado, ou gerado em outra máquina)
        if (substituir || !(cause instanceof Error) || !cause.message.startsWith('já existe o pedido') || !confirmar()) throw cause;
        substituir = true;
        resposta = await emitir();
      }
      setResultado(resposta);
      setEmitido(numero);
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

  if (sync.role !== 'administracao') {
    return (
      <section className="card emissor-gerar">
        <h2>Gerar pedido</h2>
        <p className="hint">A geração e a importação pedem a senha do escritório.</p>
        <form
          className="emissor-grade"
          onSubmit={(event) => {
            event.preventDefault();
            void liberar();
          }}
        >
          <label>
            <span>Senha do escritório</span>
            <input type="password" autoComplete="off" value={senha} onChange={(event) => setSenha(event.target.value)} />
          </label>
          <div className="emissor-clonagem-botao">
            <button type="submit" className="btn" disabled={!senha || busy}>
              {busy ? 'Confirmando…' : 'Entrar'}
            </button>
          </div>
        </form>
        {erro && (
          <p className="alert" role="alert">
            {erro}
          </p>
        )}
      </section>
    );
  }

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
          <p className="hint">Precisa corrigir? Altere os campos acima e clique em Substituir pedido.</p>
          <p>
            Pedido <strong>{emitido}</strong> gerado. Baixe o PDF:{' '}
            <a href={resultado.download} target="_blank" rel="noreferrer">
              {resultado.arquivo}
            </a>
          </p>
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
              }}
            />
          )}
        </div>
      ) : (
        <div className="emissor-acoes">
          <button type="button" className="btn" onClick={() => void gerar()} disabled={busy}>
            {busy ? 'Gerando…' : 'Gerar pedido e PDF'}
          </button>
          <span className="hint">O servidor recalcula peso, valor e veículo antes de gravar.</span>
        </div>
      )}
    </section>
  );
}
