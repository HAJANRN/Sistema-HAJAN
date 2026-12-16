import { useState } from 'react';

const CHAVES = { para: 'abatimento-para', cc: 'abatimento-cc', assinatura: 'abatimento-assinatura' } as const;
export type Envio = Record<keyof typeof CHAVES, string>;

const ler = (): Envio => ({
  para: localStorage.getItem(CHAVES.para) ?? '',
  cc: localStorage.getItem(CHAVES.cc) ?? '',
  assinatura: localStorage.getItem(CHAVES.assinatura) ?? '',
});

/** Destinatários e assinatura, lembrados neste computador. */
export function useEnvio() {
  const [envio, setEnvio] = useState(ler);
  const mudar = (campo: keyof Envio, valor: string) => {
    localStorage.setItem(CHAVES[campo], valor);
    setEnvio((atual) => ({ ...atual, [campo]: valor }));
  };
  return [envio, mudar] as const;
}

/** Preenchido uma vez; depois fica recolhido. */
export function DadosDeEnvio({ envio, mudar }: { envio: Envio; mudar: (campo: keyof Envio, valor: string) => void }) {
  const [aberto, setAberto] = useState(() => !envio.para || !envio.assinatura);

  if (!aberto) {
    return (
      <p className="abat-enviando">
        Você assina como <strong>{envio.assinatura.split('\n')[0]}</strong> e envia para <strong>{envio.para}</strong>.{' '}
        <button type="button" className="link" onClick={() => setAberto(true)}>
          Mudar
        </button>
      </p>
    );
  }
  return (
    <fieldset className="abat-dados">
      <legend>Seus dados (só precisa preencher uma vez)</legend>
      <label className="abat-campo">
        <span>E-mail de quem vai receber o pedido</span>
        <input value={envio.para} onChange={(e) => mudar('para', e.target.value)} />
      </label>
      <label className="abat-campo">
        <span>Com cópia para (se precisar)</span>
        <input value={envio.cc} onChange={(e) => mudar('cc', e.target.value)} />
      </label>
      <label className="abat-campo">
        <span>Seu nome, como assina o e-mail</span>
        <textarea rows={2} value={envio.assinatura} onChange={(e) => mudar('assinatura', e.target.value)} />
      </label>
      {envio.para && envio.assinatura && (
        <button type="button" className="btn ghost" onClick={() => setAberto(false)}>
          Pronto
        </button>
      )}
    </fieldset>
  );
}
