import { useState, useSyncExternalStore } from 'react';
import { gereSistema } from '../acessos';
import { api, type ResumoHistorico } from '../api';
import { subscribeSync, syncSnapshot } from '../sync';

const pedidos = (n: number) => (n === 1 ? '1 pedido' : `${n} pedidos`);

/** Traz uma vez o que foi gerado no Emissor Local; mostra o que entra antes de gravar. */
export function ImportarHistorico() {
  const { role } = useSyncExternalStore(subscribeSync, syncSnapshot);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [resumo, setResumo] = useState<ResumoHistorico | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async (escolhidos: File[], confirmar: boolean) => {
    setOcupado(true);
    setErro(null);
    try {
      setResumo(await api.emissorImportarHistorico(escolhidos, confirmar));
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
        Para o sistema saber o que já foi pedido, escolha o arquivo <strong>hajan_pedidos.db</strong>. Os
        pedidos que só existem na pasta <strong>Pedidos Ped+\_clone_data</strong> também podem ir: escolha os
        arquivos .json dela no segundo campo. Só acrescenta o que falta.
      </p>
      {[
        { rotulo: 'Arquivo hajan_pedidos.db', tipo: '.db', varios: false },
        { rotulo: 'Arquivos .json da pasta _clone_data', tipo: '.json', varios: true },
      ].map(({ rotulo, tipo, varios }) => (
        <label key={tipo} className="jbs-campo">
          <span>{rotulo}</span>
          <input
            type="file"
            accept={tipo}
            multiple={varios}
            disabled={ocupado}
            onChange={(event) => {
              // o que foi escolhido no outro campo continua valendo
              const outros = arquivos.filter((a) => !a.name.toLowerCase().endsWith(tipo));
              const juntos = [...outros, ...(event.target.files ?? [])];
              setArquivos(juntos);
              setResumo(null);
              if (juntos.length) void enviar(juntos, false);
            }}
          />
        </label>
      ))}
      {erro && <p className="hint" role="alert">{erro}</p>}
      {resumo && (
        <>
          <p className="hint">
            {resumo.importado ? 'Importados' : 'Vão entrar'}: <strong>{pedidos(resumo.novos.length)}</strong> e{' '}
            {resumo.instrucoes} instrução(ões). Já no sistema: {resumo.jaExistem.length}.
            {resumo.completados.length > 0 && ` Já no sistema, com dados a completar: ${resumo.completados.length}.`}
          </p>
          {resumo.conflitos.length > 0 && (
            <p className="hint">
              Não entram, porque o número já é de outro pedido no sistema: {resumo.conflitos.join(', ')}.
            </p>
          )}
          {resumo.invalidos.length > 0 && (
            <p className="hint">Não entram, porque vieram incompletos: {resumo.invalidos.join(', ')}.</p>
          )}
          {!resumo.importado && arquivos.length > 0 && (resumo.novos.length > 0 || resumo.completados.length > 0 || resumo.instrucoes > 0) && (
            <button type="button" className="btn" disabled={ocupado} onClick={() => void enviar(arquivos, true)}>
              Importar {pedidos(resumo.novos.length + resumo.completados.length)}
            </button>
          )}
        </>
      )}
    </details>
  );
}
