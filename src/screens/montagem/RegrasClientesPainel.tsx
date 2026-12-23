import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Trash2, X } from 'lucide-react';
import { api } from '../../api';
import { lojasDaRegra, type RegraCliente } from '../../montagem/regrasClientes';

interface Props {
  regras: RegraCliente[];
  /** Nomes das lojas e dos clientes do cadastro, para mostrar onde cada regra vale. */
  nomes: string[];
  /** Nomes do cadastro como o pedido usa (com o código), para escolher onde faturar. */
  clientes: string[];
  onFechar: () => void;
  onMudou: () => Promise<void>;
}

const RESTRICOES = [
  { campo: 'semFralda', rotulo: 'Só ponta de agulha sem fralda' },
  { campo: 'qtdFixa', rotulo: 'Quantidade fixa' },
  { campo: 'separaAgulha', rotulo: 'Ponta de agulha fatura separada' },
] as const;

const LUGARES = [
  { campo: 'fatQuartos', rotulo: 'Dianteiro e traseiro faturam em' },
  { campo: 'fatAgulha', rotulo: 'Ponta de agulha fatura em' },
] as const;

const VAZIA = { nome: '', semFralda: false, qtdFixa: false, separaAgulha: false, fatQuartos: '', fatAgulha: '' };

function ValeEm({ nome, nomes }: { nome: string; nomes: string[] }) {
  const lojas = lojasDaRegra(nome, nomes);
  if (!lojas.length) return <p className="mpcs-regra-vale nenhuma">Nenhuma loja do cadastro tem esse nome.</p>;
  return (
    <details className="mpcs-regra-vale">
      <summary>Vale para {lojas.length === 1 ? '1 loja ou cliente' : `${lojas.length} lojas e clientes`}</summary>
      <ul>
        {lojas.map((loja) => (
          <li key={loja}>{loja}</li>
        ))}
      </ul>
    </details>
  );
}

/** Painel lateral das restrições de clientes: vale para toda a equipe. */
export function RegrasClientesPainel({ regras, nomes, clientes, onFechar, onMudou }: Props) {
  const [form, setForm] = useState(VAZIA);
  const [editando, setEditando] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [onFechar]);

  const executar = async (acao: () => Promise<unknown>) => {
    setOcupado(true);
    setErro(null);
    try {
      await acao();
      await onMudou();
      return true;
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não consegui salvar a regra.');
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const limpar = () => {
    setForm(VAZIA);
    setEditando(null);
  };

  // cada lugar é a própria loja (vazio) ou um nome do cadastro, e os dois precisam ser diferentes
  const lugaresOk =
    !form.separaAgulha ||
    (form.fatQuartos.trim() !== form.fatAgulha.trim() &&
      LUGARES.every(({ campo }) => !form[campo].trim() || clientes.includes(form[campo].trim())));

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    if (await executar(() => api.montagemPcsRegraSalvar(form, editando ?? undefined))) limpar();
  };

  const apagar = async (regra: RegraCliente) => {
    if (!window.confirm(`Apagar a regra de ${regra.nome}?`)) return;
    if ((await executar(() => api.montagemPcsRegraApagar(regra.id))) && editando === regra.id) limpar();
  };

  return (
    <div className="overlay mpcs-gaveta-fundo" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <aside className="mpcs-gaveta" role="dialog" aria-modal="true" aria-labelledby="mpcs-regras-titulo">
        <header>
          <div>
            <h2 id="mpcs-regras-titulo">Regras de clientes</h2>
          </div>
          <button type="button" className="btn ghost small" onClick={onFechar} aria-label="Fechar">
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <form className="mpcs-regra-nova" onSubmit={salvar}>
          <label>
            <span>{editando ? 'Alterar regra' : 'Nova regra para o cliente'}</span>
            <input
              autoFocus
              list="mpcs-regra-nomes"
              value={form.nome}
              maxLength={80}
              placeholder="nome ou parte do nome"
              onChange={(e) => setForm({ ...form, nome: e.target.value })}
            />
          </label>
          <datalist id="mpcs-regra-nomes">
            {nomes.map((nome) => (
              <option key={nome} value={nome} />
            ))}
          </datalist>
          <div className="mpcs-regra-marcas">
            {RESTRICOES.map(({ campo, rotulo }) => (
              <label key={campo}>
                <input type="checkbox" checked={form[campo]} onChange={(e) => setForm({ ...form, [campo]: e.target.checked })} />
                {rotulo}
              </label>
            ))}
          </div>
          {form.separaAgulha && (
            <>
              <datalist id="mpcs-regra-lugares">
                {clientes.map((nome) => (
                  <option key={nome} value={nome} />
                ))}
              </datalist>
              {LUGARES.map(({ campo, rotulo }) => (
                <label key={campo}>
                  <span>{rotulo}</span>
                  <input list="mpcs-regra-lugares" value={form[campo]} maxLength={160} placeholder="a própria loja" onChange={(e) => setForm({ ...form, [campo]: e.target.value })} />
                  {form[campo].trim() && !clientes.includes(form[campo].trim()) && <small className="mpcs-alerta">fora do cadastro</small>}
                </label>
              ))}
            </>
          )}
          {form.nome.trim().length >= 3 && <ValeEm nome={form.nome} nomes={nomes} />}
          <div className="mpcs-regra-acoes">
            <button type="submit" className="btn primary small" disabled={ocupado || form.nome.trim().length < 3 || !RESTRICOES.some(({ campo }) => form[campo]) || !lugaresOk}>
              {editando ? 'Salvar alterações' : 'Adicionar regra'}
            </button>
            {(editando !== null || form.nome) && (
              <button type="button" className="btn ghost small" onClick={limpar}>
                Cancelar
              </button>
            )}
          </div>
        </form>
        {erro && <p className="alert" role="alert">{erro}</p>}

        <ul className="mpcs-regras">
          {!regras.length && <li className="mpcs-vazio">Nenhuma regra. Adicione a primeira acima.</li>}
          {regras.map((regra) => (
            <li key={regra.id} className={editando === regra.id ? 'editando' : ''}>
              <div className="mpcs-regra-topo">
                <strong>{regra.nome}</strong>
                <button
                  type="button"
                  className="btn ghost small"
                  aria-label={`Alterar ${regra.nome}`}
                  onClick={() => {
                    setEditando(regra.id);
                    const { nome, semFralda, qtdFixa, separaAgulha, fatQuartos, fatAgulha } = regra;
                    setForm({ nome, semFralda, qtdFixa, separaAgulha, fatQuartos, fatAgulha });
                  }}
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
                <button type="button" className="btn ghost small" aria-label={`Apagar ${regra.nome}`} disabled={ocupado} onClick={() => void apagar(regra)}>
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </div>
              <p className="mpcs-regra-selos">
                {RESTRICOES.filter(({ campo }) => regra[campo]).map(({ campo, rotulo }) => (
                  <span key={campo} className={campo}>
                    {rotulo}
                  </span>
                ))}
              </p>
              {regra.separaAgulha && (
                <p className="mpcs-regra-lugares">
                  {LUGARES.map(({ campo, rotulo }) => (
                    <span key={campo}>
                      {rotulo} <strong>{regra[campo] || 'a própria loja'}</strong>
                    </span>
                  ))}
                </p>
              )}
              <ValeEm nome={regra.nome} nomes={nomes} />
              {regra.atualizadoPor && (
                <small>
                  Alterada por {regra.atualizadoPor} em {new Date(regra.atualizadoEm).toLocaleDateString('pt-BR')}
                </small>
              )}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
