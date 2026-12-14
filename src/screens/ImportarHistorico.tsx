import { useState, useSyncExternalStore } from 'react';
import { gereSistema } from '../acessos';
import { api, type ResumoHistorico } from '../api';
import { subscribeSync, syncSnapshot } from '../sync';

const pedidos = (n: number) => (n === 1 ? '1 pedido' : `${n} pedidos`);

/** Traz uma vez o que foi gerado no Emissor Local; mostra o que entra antes de gravar. */
export function ImportarHistorico() {
  const { role } = useSyncExternalStore(subscribeSync, syncSnapshot);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [resumo, setResumo] = useState<ResumoHistorico | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (escolhido: File, confirmar: boolean) => {
    setOcupado(true);
    setErro(null);
    try {
      setResumo(await api.emissorImportarHistorico(escolhido, confirmar));
    } catch (cause) {
      setResumo(null);
      setErro(cause instanceof Error ? cause.message : 'não consegui ler o arquivo');
    } finally {
      setOcupado(false);
    }
  };

  if (!gereSistema(role)) return null;

  return (
    <details className="jbs-detalhes">
      <summary>Histórico do Emissor Local (importar)</summary>
      <p className="hint">
        Envie o arquivo <strong>hajan_pedidos.db</strong> para o sistema saber o que já foi pedido. Só
        acrescenta o que falta.
      </p>
      <input
        type="file"
        accept=".db"
        aria-label="Arquivo hajan_pedidos.db"
        disabled={ocupado}
        onChange={(event) => {
          const escolhido = event.target.files?.[0] ?? null;
          setArquivo(escolhido);
          setResumo(null);
          if (escolhido) void enviar(escolhido, false);
        }}
      />
      {erro && <p className="hint" role="alert">{erro}</p>}
      {resumo && (
        <>
          <p className="hint">
            {resumo.importado ? 'Importados' : 'Vão entrar'}: <strong>{pedidos(resumo.novos.length)}</strong> e{' '}
            {resumo.instrucoes} instrução(ões). Já no sistema: {resumo.jaExistem.length}.
          </p>
          {resumo.conflitos.length > 0 && (
            <p className="hint">
              Não entram, porque o número já é de outro pedido no sistema: {resumo.conflitos.join(', ')}.
            </p>
          )}
          {resumo.invalidos.length > 0 && (
            <p className="hint">Não entram, porque vieram incompletos: {resumo.invalidos.join(', ')}.</p>
          )}
          {!resumo.importado && arquivo && (resumo.novos.length > 0 || resumo.instrucoes > 0) && (
            <button type="button" className="btn" disabled={ocupado} onClick={() => void enviar(arquivo, true)}>
              Importar {pedidos(resumo.novos.length)}
            </button>
          )}
        </>
      )}
    </details>
  );
}
