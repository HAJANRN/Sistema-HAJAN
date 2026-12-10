import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Pencil, X } from 'lucide-react';
import { gereSistema } from '../acessos';
import { api, type CadastroDoPedido, type TipoCadastroPedido } from '../api';
import { subscribeSync, syncSnapshot } from '../sync';

/** Administração e TI? (o servidor confere de novo) */
export function usePodeGerir(): boolean {
  return gereSistema(useSyncExternalStore(subscribeSync, syncSnapshot).role);
}

const CAMPOS: Record<TipoCadastroPedido, { campo: string; rotulo: string }[]> = {
  cliente: [
    { campo: 'prazo_padrao', rotulo: 'Prazo' },
    { campo: 'cnpj', rotulo: 'CNPJ' },
    { campo: 'cidade', rotulo: 'Cidade' },
    { campo: 'uf', rotulo: 'UF' },
    { campo: 'status_cliente', rotulo: 'Status do cliente' },
    { campo: 'observacao', rotulo: 'Observação' },
  ],
  produto: [
    { campo: 'descricao', rotulo: 'Descrição' },
    { campo: 'unidade', rotulo: 'Unidade (kg, pç, cx)' },
    { campo: 'peso', rotulo: 'Peso por unidade (kg)' },
    { campo: 'categoria', rotulo: 'Categoria (PÇS, CXS…)' },
  ],
};

interface Props {
  tipo: TipoCadastroPedido;
  codigo: string;
  /** `antes` e `depois` para a tela atualizar só o que mudou no pedido em andamento. */
  onSalvo: (depois: CadastroDoPedido, antes: CadastroDoPedido) => void;
}

/** Botão "Alterar cadastro" do cliente ou produto, com o pop-up de edição. Só Administração e TI. */
export function BotaoCadastro({ tipo, codigo, onSalvo }: Props) {
  const pode = usePodeGerir();
  const [aberto, setAberto] = useState(false);
  if (!pode || !codigo) return null;
  const rotulo = `Alterar cadastro do ${tipo}`;
  return (
    <>
      <button type="button" className="btn ghost small" onClick={() => setAberto(true)} title={rotulo} aria-label={rotulo}>
        <Pencil size={13} aria-hidden="true" /> Cadastro
      </button>
      {aberto &&
        createPortal(<PopUp tipo={tipo} codigo={codigo} onSalvo={onSalvo} onFechar={() => setAberto(false)} />, document.body)}
    </>
  );
}

function PopUp({ tipo, codigo, onSalvo, onFechar }: Props & { onFechar: () => void }) {
  const [antes, setAntes] = useState<CadastroDoPedido | null>(null);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let ativo = true;
    api
      .cadastroDoPedido(tipo, codigo)
      .then((registro) => {
        if (!ativo) return;
        setAntes(registro);
        setValores(Object.fromEntries(CAMPOS[tipo].map(({ campo }) => [campo, String(registro[campo] ?? '')])));
      })
      .catch((causa) => ativo && setErro(causa instanceof Error ? causa.message : 'Não consegui ler o cadastro.'));
    return () => {
      ativo = false;
    };
  }, [tipo, codigo]);

  const salvar = async () => {
    if (!antes || salvando) return;
    setSalvando(true);
    setErro(null);
    try {
      const depois = await api.salvarCadastroDoPedido(tipo, codigo, valores);
      onSalvo(depois, antes);
      onFechar();
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui salvar.');
      setSalvando(false);
    }
  };

  // Sem <form>: o portal repassaria o envio ao formulário da carga, que está atrás.
  const teclas = (evento: KeyboardEvent) => {
    if (evento.key === 'Escape') onFechar();
    if (evento.key === 'Enter') {
      evento.preventDefault();
      void salvar();
    }
  };

  const titulo = antes?.nome ?? codigo;
  return (
    <div className="overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div className="modal cad-modal" role="dialog" aria-modal="true" aria-label={`Cadastro: ${titulo}`} onKeyDown={teclas}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">Cadastro do {tipo}</span>
            <h2>{titulo}</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={onFechar} aria-label="Fechar">
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        {antes ? (
          <div className="cad-campos">
            {CAMPOS[tipo].map(({ campo, rotulo }, indice) => (
              <label key={campo} className="cad-campo">
                <span>{rotulo}</span>
                <input autoFocus={indice === 0} value={valores[campo] ?? ''} onChange={(e) => setValores((v) => ({ ...v, [campo]: e.target.value }))} />
              </label>
            ))}
          </div>
        ) : (
          !erro && <p className="panel-sub">Carregando…</p>
        )}
        <p className="panel-sub">Vale para este pedido e para os próximos.</p>
        {erro && <p className="alert">{erro}</p>}
        <div className="modal-foot">
          <span />
          <div>
            <button type="button" className="btn ghost" onClick={onFechar}>
              Cancelar
            </button>
            <button type="button" className="btn primary" disabled={!antes || salvando} onClick={() => void salvar()}>
              {salvando ? 'Salvando…' : 'Salvar cadastro'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
