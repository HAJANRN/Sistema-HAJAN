import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Upload } from 'lucide-react';
import { abatimentosApi } from '../../abatimentos/api';
import { estadoPlanilhas } from '../../abatimentos/situacao';
import type { Painel, TipoPlanilha } from '../../abatimentos/tipos';

const PLANILHAS: { tipo: TipoPlanilha; rotulo: string; arquivo: string }[] = [
  { tipo: 'ap', rotulo: 'Créditos de devolução', arquivo: 'AP´S DISPONIVEIS' },
  { tipo: 'titulos', rotulo: 'Boletos', arquivo: 'POSIÇÃO DE TÍTULO - HAJAN' },
  { tipo: 'ra', rotulo: 'Devoluções paradas', arquivo: 'RA aguardando Assinatura' },
];

/** De quando são os dados; o envio à mão fica recolhido, porque o normal é chegar pelo e-mail. */
export function Planilhas({ importadas, onEnviada }: { importadas: Painel['importadas']; onEnviada: () => Promise<void> }) {
  const [envios, setEnvios] = useState<Partial<Record<TipoPlanilha, string>>>({});
  const estado = estadoPlanilhas(importadas, new Date());

  const enviar = async (tipo: TipoPlanilha, arquivo: File) => {
    setEnvios((e) => ({ ...e, [tipo]: 'Enviando…' }));
    try {
      await abatimentosApi.enviarPlanilha(tipo, arquivo);
      await onEnviada();
      setEnvios((e) => ({ ...e, [tipo]: 'Recebida.' }));
    } catch (causa) {
      setEnvios((e) => ({ ...e, [tipo]: causa instanceof Error && causa.message ? causa.message : 'Não consegui ler o arquivo.' }));
    }
  };

  return (
    <div className={`abat-planilhas ${estado.nivel}`}>
      <p>
        {estado.nivel === 'ok' ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertTriangle size={16} aria-hidden="true" />}
        {estado.texto}
      </p>
      <details open={estado.nivel === 'falta' ? true : undefined}>
        <summary>Enviar planilhas manualmente</summary>
        <div className="abat-envios">
          {PLANILHAS.map(({ tipo, rotulo, arquivo }) => (
            <div key={tipo} className="abat-envio">
              <label className="btn ghost">
                <Upload size={15} aria-hidden="true" />
                {rotulo}
                <input
                  type="file"
                  accept=".xlsx"
                  className="abat-arquivo"
                  aria-label={`Enviar planilha ${rotulo}`}
                  onChange={(e) => {
                    const escolhido = e.target.files?.[0];
                    e.target.value = '';
                    if (escolhido) void enviar(tipo, escolhido);
                  }}
                />
              </label>
              <small role="status">{envios[tipo] ?? `arquivo “${arquivo}”`}</small>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
