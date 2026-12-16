import { useState } from 'react';
import type { Autorizacao } from '../cargas/conversaProrrogacao';
import { htmlDaMensagem } from '../cargas/conversaProrrogacao';

interface Props {
  assunto: string;
  corpo: string;
  onAssunto: (valor: string) => void;
  onCorpo: (valor: string) => void;
  /** Resposta registrada que pode ser citada; só entra se a pessoa marcar. */
  resposta: Autorizacao | null;
  citar: boolean;
  onCitar: (marcado: boolean) => void;
}

/** O e-mail como ele chega depois de colado, com as tabelas; o texto cru fica a um clique. */
export function PreviaDoChamado({ assunto, corpo, onAssunto, onCorpo, resposta, citar, onCitar }: Props) {
  const [editando, setEditando] = useState(false);
  return (
    <section className="chamado-previa" aria-label="Prévia do e-mail">
      <label className="chamado-campo">
        <span>Assunto</span>
        <input value={assunto} onChange={(event) => onAssunto(event.target.value)} />
        <small>Mantenha o número da nota: é por ele que o sistema acha a resposta.</small>
      </label>
      {resposta && (
        <label className="chamado-autorizacao">
          <input type="checkbox" checked={citar} onChange={(event) => onCitar(event.target.checked)} />
          <span>
            Citar na mensagem: autorizado por {resposta.nome} em {resposta.data.split('-').reverse().join('/')}. Marque só se a resposta foi
            mesmo uma autorização.
          </span>
        </label>
      )}
      <div className="chamado-previa-topo">
        <h4>Mensagem</h4>
        <button type="button" className="link" onClick={() => setEditando(!editando)}>
          {editando ? 'Ver como vai chegar' : 'Editar texto'}
        </button>
      </div>
      {editando ? (
        <textarea aria-label="Texto da mensagem" value={corpo} onChange={(event) => onCorpo(event.target.value)} />
      ) : (
        // htmlDaMensagem escapa todo o texto antes de montar as tags
        <div className="chamado-folha" dangerouslySetInnerHTML={{ __html: htmlDaMensagem(corpo) }} />
      )}
    </section>
  );
}
