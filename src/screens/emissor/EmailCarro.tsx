import { useState } from 'react';
import { montarEmailCarro, type DadosEmailCarro } from '../../emissor/emailCarro';

interface Props {
  dados: DadosEmailCarro;
}

/** E-mail do carro de peças fechado: assunto e texto prontos para abrir no Gmail ou copiar. */
export function EmailCarro({ dados }: Props) {
  const inicial = montarEmailCarro(dados);
  const [assunto, setAssunto] = useState(inicial.assunto);
  const [corpo, setCorpo] = useState(inicial.corpo);
  const [copiado, setCopiado] = useState(false);

  const gmail =
    'https://mail.google.com/mail/?view=cm&fs=1' +
    `&su=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`${assunto}\n\n${corpo}`);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  };

  return (
    <div className="email-carro">
      <h3>E-mail do pedido</h3>
      <label>
        <span>Assunto</span>
        <input value={assunto} onChange={(event) => setAssunto(event.target.value)} />
      </label>
      <label>
        <span>Mensagem</span>
        <textarea rows={16} value={corpo} onChange={(event) => setCorpo(event.target.value)} />
      </label>
      <div className="emissor-acoes">
        <a className="btn" href={gmail} target="_blank" rel="noreferrer">
          Abrir no Gmail
        </a>
        <button type="button" className="btn ghost" onClick={() => void copiar()}>
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}
