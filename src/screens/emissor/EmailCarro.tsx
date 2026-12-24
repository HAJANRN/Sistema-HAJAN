import { useEffect, useState } from 'react';
import { api } from '../../api';
import { comTemperatura, linkGmail, montarEmailCarro, type DadosEmailCarro } from '../../emissor/emailCarro';

interface Props {
  dados: DadosEmailCarro;
}

const juntar = (lista: string[]) => lista.join(', ');

/** E-mail do carro de peças fechado: destinatários fixos, assunto e texto prontos para o Gmail. */
export function EmailCarro({ dados }: Props) {
  const inicial = montarEmailCarro(dados);
  const [para, setPara] = useState('');
  const [cc, setCc] = useState('');
  const [assunto, setAssunto] = useState(inicial.assunto);
  const [corpo, setCorpo] = useState(inicial.corpo);
  const [temperatura, setTemperatura] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [situacao, setSituacao] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  useEffect(() => {
    let ativo = true;
    api
      .emailCarro()
      .then((salvo) => {
        if (!ativo) return;
        setPara(juntar(salvo.para));
        setCc(juntar(salvo.cc));
      })
      .catch(() => {
        if (ativo) setSituacao({ tipo: 'erro', texto: 'Não consegui carregar os destinatários.' });
      });
    return () => {
      ativo = false;
    };
  }, []);

  const salvar = async () => {
    setSalvando(true);
    setSituacao(null);
    try {
      const salvo = await api.salvarEmailCarro({ para, cc });
      setPara(juntar(salvo.para));
      setCc(juntar(salvo.cc));
      setSituacao({ tipo: 'ok', texto: 'Destinatários salvos.' });
    } catch (cause) {
      setSituacao({ tipo: 'erro', texto: cause instanceof Error ? cause.message : 'Não consegui salvar.' });
    } finally {
      setSalvando(false);
    }
  };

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
      <div className="email-carro-destinos">
        <label>
          <span>Para</span>
          <input value={para} onChange={(event) => setPara(event.target.value)} />
        </label>
        <label>
          <span>Cc</span>
          <textarea rows={2} value={cc} onChange={(event) => setCc(event.target.value)} />
        </label>
        <button type="button" className="btn ghost small" onClick={() => void salvar()} disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar destinatários'}
        </button>
      </div>
      {situacao && (
        <p className={situacao.tipo === 'erro' ? 'alert' : 'hint'} role={situacao.tipo === 'erro' ? 'alert' : 'status'}>
          {situacao.texto}
        </p>
      )}
      <label>
        <span>Assunto</span>
        <input value={assunto} onChange={(event) => setAssunto(event.target.value)} />
      </label>
      <label>
        <span>Temperatura do carro</span>
        <input
          value={temperatura}
          placeholder="Ex.: 0 a 4 °C"
          onChange={(event) => {
            setTemperatura(event.target.value);
            setCorpo((atual) => comTemperatura(atual, event.target.value));
          }}
        />
      </label>
      <label>
        <span>Mensagem</span>
        <textarea rows={16} value={corpo} onChange={(event) => setCorpo(event.target.value)} />
      </label>
      <div className="emissor-acoes">
        <a className="btn" href={linkGmail({ para, cc, assunto, corpo })} target="_blank" rel="noreferrer">
          Abrir no Gmail
        </a>
        <button type="button" className="btn ghost" onClick={() => void copiar()}>
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}
