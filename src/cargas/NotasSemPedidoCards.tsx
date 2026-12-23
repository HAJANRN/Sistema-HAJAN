import { useEffect, useRef, useState } from 'react';
import { api, type CargaCaixariaSemPedido } from '../api';
import { textoDasCargasSemPedido } from '../emissor/solicitacao';

const CHAVE_ASSINATURA = 'hajan.assinatura-instrucoes'; // a mesma do e-mail de instruções da Caixaria
const TODAS = '*';

const dataBr = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');

/** Notas de caixaria sem pedido HAJAN, uma linha por instrução, com o e-mail que pede a instrução fechada. */
export function NotasSemPedidoCards({ abrirChave, aoFechar }: { abrirChave: string | null; aoFechar: () => void }) {
  const [cargas, setCargas] = useState<CargaCaixariaSemPedido[]>([]);
  const [cortados, setCortados] = useState<string[]>([]);
  const [pedindo, setPedindo] = useState<string | null>(null);
  const [assinatura, setAssinatura] = useState(() => localStorage.getItem(CHAVE_ASSINATURA) ?? '');
  const [aviso, setAviso] = useState('');
  const painel = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const controle = new AbortController();
    api
      .notasCaixariaSemPedido(controle.signal)
      .then(setCargas)
      .catch(() => setCargas([])); // fora do ar: a tela de Cargas segue sem o painel
    api
      .clientesIgnorados(controle.signal)
      .then(setCortados)
      .catch(() => setCortados([]));
    return () => controle.abort();
  }, [abrirChave]);

  const recarregar = () => {
    api.notasCaixariaSemPedido().then(setCargas).catch(() => setAviso('Não consegui atualizar a lista.'));
  };
  const cortar = (nome: string) =>
    api
      .ignorarCliente(nome)
      .then((lista) => {
        setCortados(lista);
        recarregar();
      })
      .catch(() => setAviso('Não consegui ignorar o cliente.'));
  const reativar = (nome: string) =>
    api
      .reativarCliente(nome)
      .then((lista) => {
        setCortados(lista);
        recarregar();
      })
      .catch(() => setAviso('Não consegui reativar o cliente.'));

  useEffect(() => {
    if (!abrirChave || !cargas.length) return;
    setPedindo(abrirChave);
    if (painel.current) painel.current.open = true;
  }, [abrirChave, cargas]);

  if (!cargas.length && !cortados.length) return null;

  const escolhidas = pedindo === TODAS ? cargas : cargas.filter((c) => c.instrucao === pedindo);
  const texto = escolhidas.length ? textoDasCargasSemPedido(escolhidas, { hora: new Date().getHours(), assinatura }) : '';
  const criarCard = (instrucao: string) =>
    api
      .criarCardDasNotas(instrucao)
      .then(({ numero }) => {
        setAviso(`Card ${numero} criado em Cargas.`);
        recarregar();
      })
      .catch((erro) => setAviso(erro instanceof Error ? erro.message : 'Não consegui criar o card.'));
  const pedir = (chave: string) => {
    setPedindo(chave);
    setAviso('');
  };
  const fechar = () => {
    setPedindo(null);
    setAviso('');
    aoFechar();
  };
  const copiar = () =>
    navigator.clipboard.writeText(texto).then(
      () => setAviso('Texto copiado.'),
      () => setAviso('O navegador não deixou copiar: selecione o texto e copie.'),
    );

  return (
    <details className="nsp" ref={painel}>
      <summary>
        Notas sem pedido <span>{cargas.length}</span>
      </summary>
      {texto && (
        <div className="nsp-email">
          <label>
            Sua assinatura
            <input
              value={assinatura}
              onChange={(e) => {
                setAssinatura(e.target.value);
                localStorage.setItem(CHAVE_ASSINATURA, e.target.value);
              }}
            />
          </label>
          <textarea readOnly rows={Math.min(14, texto.split('\n').length + 1)} value={texto} />
          <div className="nsp-botoes">
            <button type="button" className="btn small" onClick={() => void copiar()}>
              Copiar
            </button>
            <a
              className="btn small ghost"
              target="_blank"
              rel="noreferrer"
              href={`https://mail.google.com/mail/?view=cm&su=${encodeURIComponent('Instrução fechada')}&body=${encodeURIComponent(texto)}`}
            >
              Abrir no Gmail
            </a>
            <button type="button" className="nsp-acao" onClick={fechar}>
              Fechar
            </button>
            {aviso && <span role="status">{aviso}</span>}
          </div>
        </div>
      )}
      <ul className="nsp-lista">
        {cargas.map((c) => (
          <li key={c.instrucao}>
            <div>
              <strong>Instrução {c.instrucao}</strong> {dataBr(c.data)}
              {c.semInstrucaoFechada && <span className="nsp-selo">Sem instrução fechada</span>}
              <p title={c.clientes.join(', ')}>
                {c.clientes.join(', ')}, NF {c.notas.map((n) => n.numero).join(', ')}
              </p>
            </div>
            <div className="nsp-acoes">
              <button type="button" className="nsp-acao" onClick={() => void criarCard(c.instrucao)}>
                Criar card
              </button>
              <button type="button" className="nsp-acao" onClick={() => pedir(c.instrucao)}>
                Pedir instrução
              </button>
              {c.semInstrucaoFechada &&
                c.clientes.slice(0, 3).map((nome) => (
                  <button key={nome} type="button" className="nsp-acao nsp-ignorar" title={nome} onClick={() => void cortar(nome)}>
                    Ignorar {nome.split(' ')[0]}
                  </button>
                ))}
            </div>
          </li>
        ))}
      </ul>
      {aviso && !texto && (
        <p className="nsp-rodape" role="status">
          {aviso}
        </p>
      )}
      {cortados.length > 0 && (
        <div className="nsp-rodape nsp-cortados">
          Ignorados:{' '}
          {cortados.map((nome) => (
            <button key={nome} type="button" className="nsp-acao" title="Reativar" onClick={() => void reativar(nome)}>
              {nome} ×
            </button>
          ))}
        </div>
      )}
      {cargas.length > 1 && (
        <div className="nsp-rodape">
          <button type="button" className="btn small" onClick={() => pedir(TODAS)}>
            Pedir todas
          </button>
        </div>
      )}
    </details>
  );
}
