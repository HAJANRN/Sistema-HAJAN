import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { DatabaseZap, Pencil, Plus, Store, X } from 'lucide-react';
import { api, type CadastroCampo, type CadastroDefinicao, type CadastroRegistro } from '../api';
import { fmtKg, fmtMoney } from '../utils';

type Entidade =
  | 'clientes'
  | 'produtos'
  | 'unidades'
  | 'transportadoras'
  | 'motoristas'
  | 'rotas'
  | 'vendedores'
  | 'categorias_preco';

const ABAS: { id: Entidade; rotulo: string; busca: string }[] = [
  { id: 'clientes', rotulo: 'Clientes', busca: 'Código ou nome do cliente' },
  { id: 'produtos', rotulo: 'Produtos', busca: 'Código, descrição ou marca' },
  { id: 'unidades', rotulo: 'Unidades', busca: 'Sigla, nome ou cidade' },
  { id: 'transportadoras', rotulo: 'Transportadoras', busca: 'Nome, CNPJ ou cidade' },
  { id: 'motoristas', rotulo: 'Motoristas', busca: 'Nome, CPF, placa ou telefone' },
  { id: 'rotas', rotulo: 'Rotas', busca: 'Código ou nome da rota' },
  { id: 'vendedores', rotulo: 'Vendedores', busca: 'Nome, praça ou nome no Emissor' },
  { id: 'categorias_preco', rotulo: 'Categorias de preço', busca: 'Nome da categoria' },
];

/** Nome curto de um registro para listas de escolha e para as colunas de referência. */
function rotuloDe(entidade: string, registro: CadastroRegistro): string {
  const t = (campo: string) => (registro[campo] == null ? '' : String(registro[campo]));
  if (entidade === 'unidades') return `${t('sigla')} · ${t('nome')}`;
  if (entidade === 'clientes') return t('codigo') ? `${t('nome')} (${t('codigo')})` : t('nome');
  return t('nome') || `#${registro.id}`;
}

type Referencias = Record<string, Map<number, string>>;

interface Coluna {
  titulo: string;
  valor: (registro: CadastroRegistro, refs: Referencias) => string;
  classe?: string;
}

const txt = (campo: string) => (registro: CadastroRegistro) =>
  registro[campo] == null || registro[campo] === '' ? '—' : String(registro[campo]);
const ref = (campo: string, entidade: string) => (registro: CadastroRegistro, refs: Referencias) => {
  const id = registro[campo];
  return typeof id === 'number' ? (refs[entidade]?.get(id) ?? `#${id}`) : '—';
};
const local = (registro: CadastroRegistro) =>
  [registro.cidade, registro.uf].filter((parte) => parte != null && parte !== '').join('/') || '—';
const dataBr = (campo: string) => (registro: CadastroRegistro) => {
  const valor = registro[campo];
  return typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}/.test(valor)
    ? valor.slice(0, 10).split('-').reverse().join('/')
    : '—';
};

const COLUNAS: Record<Entidade, Coluna[]> = {
  clientes: [
    { titulo: 'Código', valor: txt('codigo'), classe: 'mono' },
    { titulo: 'Cliente', valor: txt('nome') },
    { titulo: 'Lojas', valor: (r) => String(r.lojas_ativas ?? 0), classe: 'num' },
    { titulo: 'Categoria de preço', valor: ref('categoria_preco_id', 'categorias_preco') },
    { titulo: 'Vendedor', valor: ref('vendedor_id', 'vendedores') },
    { titulo: 'Limite', valor: (r) => (typeof r.limite_credito === 'number' ? fmtMoney(r.limite_credito) : '—'), classe: 'num' },
  ],
  produtos: [
    { titulo: 'Código', valor: txt('codigo'), classe: 'mono' },
    { titulo: 'Descrição', valor: txt('descricao') },
    { titulo: 'Categoria', valor: txt('categoria') },
    { titulo: 'Un.', valor: txt('unidade') },
    { titulo: 'Peso padrão', valor: (r) => (typeof r.peso_padrao === 'number' ? fmtKg(r.peso_padrao) : '—'), classe: 'num' },
    { titulo: 'Estado', valor: txt('estado_fisico') },
    { titulo: 'Linha / marca', valor: txt('linha_marca') },
  ],
  unidades: [
    { titulo: 'Sigla', valor: txt('sigla'), classe: 'mono' },
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'Cidade', valor: local },
    { titulo: 'CNPJ', valor: txt('cnpj'), classe: 'mono' },
    { titulo: 'SIF', valor: txt('sif') },
  ],
  transportadoras: [
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'CNPJ', valor: txt('cnpj'), classe: 'mono' },
    { titulo: 'Cidade', valor: local },
    { titulo: 'RNTRC', valor: txt('rntrc') },
    { titulo: 'Telefone', valor: txt('telefone') },
  ],
  motoristas: [
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'CPF', valor: txt('cpf'), classe: 'mono' },
    { titulo: 'Placa', valor: txt('placa_padrao'), classe: 'mono' },
    { titulo: 'CNH', valor: (r) => [r.cnh_categoria, dataBr('cnh_validade')(r)].filter((p) => p && p !== '—').join(' · ') || '—' },
    { titulo: 'Transportadora', valor: ref('transportadora_id', 'transportadoras') },
    { titulo: 'Telefone', valor: txt('telefone') },
  ],
  rotas: [
    { titulo: 'Código', valor: txt('codigo'), classe: 'mono' },
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'Unidade de origem', valor: ref('unidade_id', 'unidades') },
    { titulo: 'Pedidos', valor: (r) => String(r.pedidos ?? 0), classe: 'num' },
    { titulo: 'Cidades atendidas', valor: (r) => String(r.cidades ?? 0), classe: 'num' },
    { titulo: 'Último embarque', valor: dataBr('ultimo_embarque') },
  ],
  vendedores: [
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'Praça', valor: txt('praca') },
    { titulo: 'Nome no Emissor', valor: txt('apelido_esc') },
    { titulo: 'Código', valor: txt('codigo'), classe: 'mono' },
    { titulo: 'Comissão', valor: (r) => (typeof r.comissao_percentual === 'number' ? `${r.comissao_percentual}%` : '—'), classe: 'num' },
  ],
  categorias_preco: [
    { titulo: 'Nome', valor: txt('nome') },
    { titulo: 'Descrição', valor: txt('descricao') },
  ],
};

const POR_PAGINA = 50;
const msg = (causa: unknown) => (causa instanceof Error ? causa.message : 'falha na comunicação com o servidor');

/** Listas curtas das entidades referenciadas (para colunas e selects). */
function useReferencias(definicoes: Record<string, CadastroDefinicao> | null, versao: number) {
  const [refs, setRefs] = useState<Referencias>({});
  useEffect(() => {
    if (!definicoes) return;
    const alvos = new Set<string>();
    for (const definicao of Object.values(definicoes)) {
      for (const campo of definicao.campos) if (campo.tipo === 'ref' && campo.ref) alvos.add(campo.ref);
    }
    let ativo = true;
    Promise.all(
      [...alvos].map(async (alvo) => {
        const lista = await api.cadastrosListar(alvo, { ativos: 'todos', limite: 500 });
        return [alvo, new Map(lista.itens.map((item) => [item.id, rotuloDe(alvo, item)]))] as const;
      }),
    )
      .then((pares) => {
        if (ativo) setRefs(Object.fromEntries(pares));
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [definicoes, versao]);
  return refs;
}

export function CadastrosScreen() {
  const [definicoes, setDefinicoes] = useState<Record<string, CadastroDefinicao> | null>(null);
  const [resumo, setResumo] = useState<Record<string, number> | null>(null);
  const [aba, setAba] = useState<Entidade>('clientes');
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [ativos, setAtivos] = useState<'sim' | 'nao' | 'todos'>('sim');
  const [pagina, setPagina] = useState(1);
  const [lista, setLista] = useState<{ total: number; itens: CadastroRegistro[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [editando, setEditando] = useState<{ entidade: string; registro: CadastroRegistro | null; fixos?: Record<string, unknown> } | null>(null);
  const [importando, setImportando] = useState(false);
  const refs = useReferencias(definicoes, versao);

  useEffect(() => {
    api.cadastrosCampos().then(setDefinicoes).catch((causa) => setErro(msg(causa)));
  }, []);
  useEffect(() => {
    api.cadastrosResumo().then(setResumo).catch(() => {});
  }, [versao]);

  // Busca espera o usuário parar de digitar.
  useEffect(() => {
    const espera = setTimeout(() => {
      setBuscaAplicada(busca);
      setPagina(1);
    }, 300);
    return () => clearTimeout(espera);
  }, [busca]);

  useEffect(() => {
    const controle = new AbortController();
    setErro(null);
    api
      .cadastrosListar(aba, { q: buscaAplicada, ativos, pagina, limite: POR_PAGINA }, controle.signal)
      .then((resposta) => setLista({ total: resposta.total, itens: resposta.itens }))
      .catch((causa) => {
        if (!controle.signal.aborted) setErro(msg(causa));
      });
    return () => controle.abort();
  }, [aba, buscaAplicada, ativos, pagina, versao]);

  const trocarAba = (nova: Entidade) => {
    setAba(nova);
    setBusca('');
    setBuscaAplicada('');
    setPagina(1);
    setLista(null);
    setAviso(null);
  };

  const recarregar = useCallback(() => setVersao((n) => n + 1), []);

  const importar = async () => {
    setImportando(true);
    setAviso(null);
    try {
      const { acrescentados, atualizados } = await api.cadastrosImportar();
      const novos = Object.entries(acrescentados).filter(([, n]) => n > 0);
      const partes: string[] = [];
      if (novos.length) partes.push(`acrescentados: ${novos.map(([nome, n]) => `${n} ${nome}`).join(', ')}`);
      if (typeof atualizados === 'number' && atualizados > 0) partes.push(`produtos atualizados: ${atualizados}`);
      setAviso(partes.length ? partes.join('. ') + '.' : 'Os cadastros já estão em dia com o Emissor e os pedidos.');
      recarregar();
    } catch (causa) {
      setAviso(msg(causa));
    } finally {
      setImportando(false);
    }
  };

  const abaAtual = ABAS.find((item) => item.id === aba)!;
  const paginas = lista ? Math.max(1, Math.ceil(lista.total / POR_PAGINA)) : 1;
  const definicao = definicoes?.[aba];

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Cadastros base</span>
            <h2>{abaAtual.rotulo}</h2>
            <p className="panel-sub">
              Clientes com suas lojas e CNPJs, produtos, unidades, transportadoras, motoristas, rotas e vendedores. A
              carga inicial usa só o que já existe no Emissor e nos pedidos; o resto é preenchido aqui.
            </p>
          </div>
          <div className="panel-head-side">
            <button type="button" className="btn ghost" onClick={importar} disabled={importando}>
              <DatabaseZap size={15} aria-hidden="true" />
              {importando ? 'Buscando…' : 'Buscar novos no Emissor'}
            </button>
          </div>
        </div>
        <div className="cad-abas" role="tablist" aria-label="Cadastros">
          {ABAS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={aba === item.id}
              className={aba === item.id ? 'active' : ''}
              onClick={() => trocarAba(item.id)}
            >
              {item.rotulo}
              {resumo && <span className="cad-conta">{resumo[item.id] ?? 0}</span>}
            </button>
          ))}
        </div>
        {aviso && <p className="cad-aviso">{aviso}</p>}
      </section>

      <section className="cad-toolbar">
        <input
          type="search"
          className="search cad-busca"
          placeholder={abaAtual.busca}
          value={busca}
          onChange={(evento) => setBusca(evento.target.value)}
          aria-label={`Buscar em ${abaAtual.rotulo}`}
        />
        <div className="segmented" role="group" aria-label="Situação">
          {(
            [
              ['sim', 'Ativos'],
              ['nao', 'Inativos'],
              ['todos', 'Todos'],
            ] as const
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              className={ativos === valor ? 'active' : ''}
              aria-pressed={ativos === valor}
              onClick={() => {
                setAtivos(valor);
                setPagina(1);
              }}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn primary"
          disabled={!definicao}
          onClick={() => setEditando({ entidade: aba, registro: null })}
        >
          <Plus size={15} aria-hidden="true" />
          Novo
        </button>
      </section>

      {erro ? (
        <section className="empty">
          <h3>Não foi possível carregar os cadastros</h3>
          <p>{erro}</p>
        </section>
      ) : lista === null ? (
        <section className="empty">
          <h3>Carregando…</h3>
        </section>
      ) : lista.itens.length === 0 ? (
        <section className="empty">
          <h3>{buscaAplicada.trim() ? 'Nada encontrado com esta busca' : `Nenhum registro em ${abaAtual.rotulo}`}</h3>
          <p>
            {buscaAplicada.trim()
              ? 'Confira o que foi digitado ou troque o filtro de situação.'
              : 'Este cadastro não tem fonte no sistema: use "Novo" para preencher.'}
          </p>
        </section>
      ) : (
        <>
          <div className="pedidos-table-wrap">
            <table className="pedidos-table cad-tabela">
              <thead>
                <tr>
                  {COLUNAS[aba].map((coluna) => (
                    <th key={coluna.titulo} className={coluna.classe}>
                      {coluna.titulo}
                    </th>
                  ))}
                  <th aria-label="Ações" />
                </tr>
              </thead>
              <tbody>
                {lista.itens.map((registro) => (
                  <tr key={registro.id} className={registro.ativo ? '' : 'cad-inativo'}>
                    {COLUNAS[aba].map((coluna) => (
                      <td key={coluna.titulo} className={coluna.classe}>
                        {coluna.valor(registro, refs)}
                      </td>
                    ))}
                    <td className="cad-acoes">
                      {!registro.ativo && <span className="cad-selo">inativo</span>}
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => setEditando({ entidade: aba, registro })}
                        aria-label={`Editar ${rotuloDe(aba, registro)}`}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cad-paginacao">
            <span>
              {lista.total} registro{lista.total === 1 ? '' : 's'}
              {paginas > 1 ? ` · página ${pagina} de ${paginas}` : ''}
            </span>
            {paginas > 1 && (
              <div>
                <button type="button" className="btn ghost small" disabled={pagina <= 1} onClick={() => setPagina((p) => p - 1)}>
                  Anterior
                </button>
                <button type="button" className="btn ghost small" disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)}>
                  Próxima
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {editando && definicoes && (
        <FormularioCadastro
          entidade={editando.entidade}
          definicoes={definicoes}
          refs={refs}
          registro={editando.registro}
          fixos={editando.fixos}
          onFechar={() => setEditando(null)}
          onSalvo={() => recarregar()}
        />
      )}
    </>
  );
}

const paraTexto = (valor: unknown) => (valor == null ? '' : typeof valor === 'number' ? String(valor) : String(valor));

function FormularioCadastro({
  entidade,
  definicoes,
  refs,
  registro: inicial,
  fixos,
  onFechar,
  onSalvo,
}: {
  entidade: string;
  definicoes: Record<string, CadastroDefinicao>;
  refs: Referencias;
  registro: CadastroRegistro | null;
  fixos?: Record<string, unknown>;
  onFechar: () => void;
  onSalvo: (registro: CadastroRegistro) => void;
}) {
  const definicao = definicoes[entidade];
  const [registro, setRegistro] = useState<CadastroRegistro | null>(inicial);
  const campos = definicao.campos.filter((campo) => !(fixos && campo.nome in fixos));
  const valoresDe = (fonte: CadastroRegistro | null) =>
    Object.fromEntries(definicao.campos.map((campo) => [campo.nome, paraTexto(fonte?.[campo.nome])]));
  const [valores, setValores] = useState<Record<string, string>>(() => valoresDe(inicial));
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [loja, setLoja] = useState<{ registro: CadastroRegistro | null } | null>(null);

  // Cliente aberto: busca de novo para trazer as lojas.
  const recarregarCliente = useCallback(async () => {
    if (entidade !== 'clientes' || !registro) return;
    try {
      setRegistro(await api.cadastroObter('clientes', registro.id));
    } catch (causa) {
      setErro(msg(causa));
    }
  }, [entidade, registro?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void recarregarCliente();
  }, [recarregarCliente]);

  useEffect(() => {
    const fechar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape' && !loja) onFechar();
    };
    window.addEventListener('keydown', fechar);
    return () => window.removeEventListener('keydown', fechar);
  }, [onFechar, loja]);

  const alterados = useMemo(() => {
    const original = valoresDe(registro);
    return campos.filter((campo) => (valores[campo.nome] ?? '') !== (original[campo.nome] ?? ''));
  }, [valores, registro]); // eslint-disable-line react-hooks/exhaustive-deps

  const salvar = async (evento: FormEvent) => {
    evento.preventDefault();
    setErro(null);
    const corpo: Record<string, unknown> = { ...(fixos ?? {}) };
    for (const campo of registro ? alterados : campos) {
      const valor = valores[campo.nome] ?? '';
      corpo[campo.nome] = valor === '' ? null : campo.tipo === 'booleano' ? valor === '1' : valor;
    }
    if (registro && !alterados.length) return onFechar();
    setSalvando(true);
    try {
      const salvo = registro
        ? await api.cadastroAtualizar(entidade, registro.id, corpo)
        : await api.cadastroCriar(entidade, corpo);
      onSalvo(salvo);
      if (entidade === 'clientes' && !registro) {
        // cliente novo: continua aberto para cadastrar as lojas
        setRegistro(salvo);
        setValores(valoresDe(salvo));
      } else {
        onFechar();
      }
    } catch (causa) {
      setErro(msg(causa));
    } finally {
      setSalvando(false);
    }
  };

  const alternarAtivo = async () => {
    if (!registro) return;
    setErro(null);
    setSalvando(true);
    try {
      const salvo = registro.ativo
        ? await api.cadastroInativar(entidade, registro.id)
        : await api.cadastroAtualizar(entidade, registro.id, { ativo: true });
      onSalvo(salvo);
      onFechar();
    } catch (causa) {
      setErro(msg(causa));
    } finally {
      setSalvando(false);
    }
  };

  const titulo = registro ? rotuloDe(entidade, registro) : `Novo: ${definicao.rotulo.toLowerCase()}`;

  return (
    <div className="overlay" role="presentation" onMouseDown={(evento) => evento.target === evento.currentTarget && !loja && onFechar()}>
      <form className="modal cad-modal" role="dialog" aria-modal="true" aria-label={titulo} onSubmit={salvar}>
        <div className="modal-head">
          <div>
            <span className="eyebrow">
              {definicao.rotulo}
              {registro ? ` · ${registro.origem === 'importado' ? 'veio dos dados existentes' : 'digitado aqui'}` : ''}
            </span>
            <h2>{titulo}</h2>
          </div>
          <button type="button" className="btn ghost" onClick={onFechar} aria-label="Fechar">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="cad-campos">
          {campos.map((campo) => (
            <CampoFormulario
              key={campo.nome}
              campo={campo}
              valor={valores[campo.nome] ?? ''}
              opcoesRef={campo.ref ? refs[campo.ref] : undefined}
              onChange={(valor) => setValores((atual) => ({ ...atual, [campo.nome]: valor }))}
            />
          ))}
        </div>

        {entidade === 'clientes' && registro && (
          <section className="cad-lojas">
            <div className="cad-lojas-head">
              <span className="eyebrow">
                <Store size={13} aria-hidden="true" /> Lojas e CNPJs
              </span>
              <button type="button" className="btn ghost small" onClick={() => setLoja({ registro: null })}>
                <Plus size={13} aria-hidden="true" />
                Nova loja
              </button>
            </div>
            {registro.lojas && registro.lojas.length > 0 ? (
              <ul>
                {registro.lojas.map((item) => (
                  <li key={item.id} className={item.ativo ? '' : 'cad-inativo'}>
                    <div>
                      <strong>{String(item.nome)}</strong>
                      <span>
                        {[item.codigo && `cód. ${item.codigo}`, item.cnpj ?? 'sem CNPJ', local(item) !== '—' ? local(item) : null, item.prazo_padrao]
                          .filter(Boolean)
                          .join(' · ')}
                        {!item.ativo && ' · inativa'}
                      </span>
                    </div>
                    <button type="button" className="btn ghost small" onClick={() => setLoja({ registro: item })}>
                      <Pencil size={13} aria-hidden="true" />
                      Editar
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">Nenhuma loja cadastrada para este cliente.</p>
            )}
          </section>
        )}

        {erro && <p className="alert">{erro}</p>}

        <div className="modal-foot">
          {registro ? (
            <button type="button" className="btn ghost" onClick={alternarAtivo} disabled={salvando}>
              {registro.ativo ? 'Inativar' : 'Reativar'}
            </button>
          ) : (
            <span />
          )}
          <div>
            <button type="button" className="btn ghost" onClick={onFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn primary" disabled={salvando || (Boolean(registro) && !alterados.length)}>
              {salvando ? 'Salvando…' : registro ? 'Salvar alterações' : 'Cadastrar'}
            </button>
          </div>
        </div>
      </form>

      {loja && registro && (
        <FormularioCadastro
          entidade="lojas"
          definicoes={definicoes}
          refs={refs}
          registro={loja.registro}
          fixos={{ cliente_id: registro.id }}
          onFechar={() => setLoja(null)}
          onSalvo={() => {
            void recarregarCliente();
            onSalvo(registro);
          }}
        />
      )}
    </div>
  );
}

function CampoFormulario({
  campo,
  valor,
  opcoesRef,
  onChange,
}: {
  campo: CadastroCampo;
  valor: string;
  opcoesRef?: Map<number, string>;
  onChange: (valor: string) => void;
}) {
  const id = `cad-${campo.nome}`;
  const rotulo = (
    <label htmlFor={id} className="field-label">
      {campo.rotulo}
      {campo.obrigatorio && <span aria-hidden="true"> *</span>}
    </label>
  );
  const largo = campo.max != null && campo.max > 200 ? ' largo' : '';
  let controle;
  if (campo.tipo === 'enum' || campo.tipo === 'booleano' || campo.tipo === 'ref') {
    const opcoes =
      campo.tipo === 'enum'
        ? (campo.opcoes ?? [])
        : campo.tipo === 'booleano'
          ? [
              { valor: '1', rotulo: 'Sim' },
              { valor: '0', rotulo: 'Não' },
            ]
          : [...(opcoesRef ?? new Map()).entries()]
              .map(([chave, nome]) => ({ valor: String(chave), rotulo: nome }))
              .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
    controle = (
      <select id={id} value={valor} onChange={(evento) => onChange(evento.target.value)} required={campo.obrigatorio}>
        <option value="">{campo.obrigatorio ? 'Escolha…' : '— não informado —'}</option>
        {opcoes.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor}>
            {opcao.rotulo}
          </option>
        ))}
      </select>
    );
  } else if (campo.max != null && campo.max > 200 && (campo.tipo === 'texto' || campo.tipo === 'emails')) {
    controle = (
      <textarea id={id} value={valor} maxLength={campo.max} rows={3} onChange={(evento) => onChange(evento.target.value)} />
    );
  } else {
    const tipoInput =
      campo.tipo === 'data' ? 'date' : campo.tipo === 'email' ? 'email' : campo.tipo === 'numero' || campo.tipo === 'inteiro' ? 'number' : 'text';
    const dica: Partial<Record<CadastroCampo['tipo'], string>> = {
      cnpj: '00.000.000/0000-00',
      cpf: '000.000.000-00',
      placa: 'ABC1D23',
      uf: 'ex.: RN',
      ncm: '8 dígitos',
    };
    controle = (
      <input
        id={id}
        type={tipoInput}
        value={valor}
        required={campo.obrigatorio}
        maxLength={campo.tipo === 'uf' ? 2 : campo.max}
        min={campo.min}
        step={campo.tipo === 'numero' ? 'any' : undefined}
        placeholder={dica[campo.tipo]}
        inputMode={campo.tipo === 'cnpj' || campo.tipo === 'cpf' || campo.tipo === 'ncm' ? 'numeric' : undefined}
        onChange={(evento) => onChange(evento.target.value)}
      />
    );
  }
  return (
    <div className={`cad-campo${largo}`}>
      {rotulo}
      {controle}
    </div>
  );
}
