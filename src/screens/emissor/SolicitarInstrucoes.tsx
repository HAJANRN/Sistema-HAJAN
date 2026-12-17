import { useState } from 'react';
import { api } from '../../api';
import { instrucoesMarcadas, linhaDaInstrucao, mudouDepoisDoPedido, textoDaSolicitacao } from '../../emissor/solicitacao';
import type { InstrucaoRelatorioJbs } from '../../emissor/tipos';

const CHAVE_ASSINATURA = 'hajan.assinatura-instrucoes';

function hojeIso(): string {
  const agora = new Date();
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
}

/** O que mudou nos pedidos já feitos desta instrução (sem o "Pedido nº X: mudou" do começo). */
function mudancas(instrucoes: InstrucaoRelatorioJbs[], chave: string): string[] {
  return instrucoes
    .filter((i) => linhaDaInstrucao(i) === chave && mudouDepoisDoPedido(i))
    .flatMap((i) => i.status.mudancas ?? [])
    .map((m) => m.replace(/\. Atualize o pedido\.$/, ''));
}

/** Monta o e-mail que pede os PDFs das instruções e o PDF de controle que vai anexado. */
export function SolicitarInstrucoes({
  instrucoes,
  escolhas,
  onEscolhas,
}: {
  instrucoes: InstrucaoRelatorioJbs[];
  /** O que foi marcado ou desmarcado à mão; o resto segue o padrão. */
  escolhas: Record<string, boolean>;
  onEscolhas: (escolhas: Record<string, boolean>) => void;
}) {
  const chaves = [...new Set(instrucoes.map(linhaDaInstrucao))];
  const marcadas = instrucoesMarcadas(instrucoes, escolhas);
  const [assinatura, setAssinatura] = useState(() => localStorage.getItem(CHAVE_ASSINATURA) ?? '');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const escolhidas = instrucoes.filter((i) => marcadas.has(linhaDaInstrucao(i)));
  const semCadastro = [...new Set(escolhidas.flatMap((i) => i.linhas.flatMap((l) => l.foraDoCadastro)))];
  const texto = escolhidas.length ? textoDaSolicitacao(escolhidas, { hora: new Date().getHours(), assinatura }) : '';

  const marcar = (chave: string, sim: boolean) => {
    onEscolhas({ ...escolhas, [chave]: sim });
    setAviso('');
  };

  const mudarAssinatura = (valor: string) => {
    setAssinatura(valor);
    localStorage.setItem(CHAVE_ASSINATURA, valor);
    setAviso('');
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setAviso('Texto copiado. Cole na resposta do Gmail.');
    } catch {
      setAviso('O navegador não deixou copiar: selecione o texto abaixo e copie.');
    }
  };

  const baixar = async () => {
    setOcupado(true);
    setErro(null);
    try {
      await api.emissorJbsSolicitacaoPdf(hojeIso(), escolhidas);
    } catch (cause) {
      setErro(cause instanceof Error ? cause.message : 'não consegui gerar o PDF');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="jbs-solicitacao">
      <h4>Pedir as instruções por e-mail</h4>
      <p className="hint">
        Vêm marcadas as Inst. Filiais que ainda não têm pedido e as que já têm, mas a JBS mudou (carro, instrução, datas,
        produtos ou entregas).
      </p>
      <div className="jbs-solicitacao-lista">
        {chaves.map((chave) => (
          <label key={chave}>
            <input type="checkbox" checked={marcadas.has(chave)} onChange={(e) => marcar(chave, e.target.checked)} />
            <span>
              {chave}
              {instrucoes.some((i) => i.pdfRecebido && linhaDaInstrucao(i) === chave) && ' · PDF já recebido'}
              {mudancas(instrucoes, chave).map((texto) => (
                <small key={texto} className="jbs-solicitacao-mudou">
                  Mudou: {texto}
                </small>
              ))}
            </span>
          </label>
        ))}
      </div>
      <label className="jbs-solicitacao-campo">
        Sua assinatura (fica guardada neste computador)
        <textarea rows={4} value={assinatura} onChange={(e) => mudarAssinatura(e.target.value)} />
      </label>
      {texto && (
        <label className="jbs-solicitacao-campo">
          Texto do e-mail
          <textarea readOnly rows={Math.min(16, texto.split('\n').length + 1)} value={texto} />
        </label>
      )}
      {semCadastro.length > 0 && (
        <p className="alert" role="alert">
          Produto fora do cadastro: vai no PDF marcado, sem contar no peso e no valor. {semCadastro.join('; ')}
        </p>
      )}
      <div className="jbs-botoes">
        <button type="button" className="btn primary" disabled={!texto} onClick={() => void copiar()}>
          Copiar texto
        </button>
        <button type="button" className="btn" disabled={!texto || ocupado} onClick={() => void baixar()}>
          {ocupado ? 'Gerando…' : 'Baixar PDF'}
        </button>
      </div>
      {aviso && (
        <p className="hint" role="status">
          {aviso}
        </p>
      )}
      {erro && (
        <p className="alert" role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
