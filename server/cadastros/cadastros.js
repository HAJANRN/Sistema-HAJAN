/**
 * Cadastros Base: clientes (com várias lojas/CNPJs, categoria de preço e regras fiscais), produtos,
 * unidades/plantas, transportadoras, motoristas, rotas e vendedores.
 *
 * As tabelas cad_* são do próprio sistema e não são apagadas pela importação de planilhas do
 * Emissor (que troca emissor_* inteiras). A carga inicial copia só o que já existe de verdade no
 * banco (emissor_clientes, emissor_limites_clientes, emissor_produtos,
 * emissor_unidades_carregamento e as rotas dos pedidos); o que não tem fonte fica vazio para ser
 * preenchido na tela. A carga é idempotente: cada registro importado guarda a sua chave de origem
 * e uma nova carga só acrescenta o que ainda não existe, sem desfazer edições.
 */
import { semearDestinatarios } from './destinatariosFaturamento.js';
import { gravar } from '../emissor/emissorBanco.js';
import { salvarCadastroDoPedido } from './cadastroPedido.js';
import { conciliarCadastros } from './cadastroParaPedido.js';
import { marcarBaseAlterada } from '../base/versaoBase.js';

// ---------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------

const UFS = new Set(
  'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '),
);

export const soDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

/** CNPJ com dígitos verificadores corretos (14 dígitos, não repetidos). */
export function cnpjValido(valor) {
  const d = soDigitos(valor);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const digito = (base) => {
    let peso = base.length - 7;
    let soma = 0;
    for (const n of base) {
      soma += Number(n) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = digito(d.slice(0, 12));
  const d2 = digito(d.slice(0, 12) + d1);
  return d.endsWith(`${d1}${d2}`);
}

/** CPF com dígitos verificadores corretos. */
export function cpfValido(valor) {
  const d = soDigitos(valor);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const digito = (base) => {
    const soma = [...base].reduce((total, n, i) => total + Number(n) * (base.length + 1 - i), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };
  const d1 = digito(d.slice(0, 9));
  const d2 = digito(d.slice(0, 9) + d1);
  return d.endsWith(`${d1}${d2}`);
}

export const formatarCnpj = (d) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
export const formatarCpf = (d) => d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

/** Placa antiga (ABC1234) ou Mercosul (ABC1D23), sem traço e em maiúsculas. */
export function normalizarPlaca(valor) {
  const placa = String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(placa) ? placa : null;
}

const erro400 = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });

/**
 * Tipos de campo:
 *  texto (max), codigo, enum (opcoes), numero (min/max), inteiro, booleano, data, uf, cnpj, cpf,
 *  placa, ncm, email, ref (entidade).
 */
function normalizarCampo(campo, valor) {
  if (valor === undefined) return undefined;
  if (valor === null || (typeof valor === 'string' && valor.trim() === '')) {
    if (campo.obrigatorio) throw erro400(`${campo.rotulo} é obrigatório`);
    return null;
  }
  const texto = String(valor).trim();
  switch (campo.tipo) {
    case 'texto':
    case 'codigo': {
      const max = campo.max ?? (campo.tipo === 'codigo' ? 40 : 200);
      if (texto.length > max) throw erro400(`${campo.rotulo}: no máximo ${max} caracteres`);
      return campo.tipo === 'codigo' ? texto.toUpperCase() : texto;
    }
    case 'enum': {
      if (!campo.opcoes.some((opcao) => opcao.valor === texto)) {
        throw erro400(`${campo.rotulo}: valor inválido`);
      }
      return texto;
    }
    case 'numero':
    case 'inteiro': {
      const numero = Number(texto.replace(',', '.'));
      if (!Number.isFinite(numero)) throw erro400(`${campo.rotulo}: número inválido`);
      if (campo.tipo === 'inteiro' && !Number.isInteger(numero)) throw erro400(`${campo.rotulo}: use um número inteiro`);
      if (campo.min != null && numero < campo.min) throw erro400(`${campo.rotulo}: mínimo ${campo.min}`);
      if (campo.max != null && numero > campo.max) throw erro400(`${campo.rotulo}: máximo ${campo.max}`);
      return numero;
    }
    case 'booleano':
      if (valor === true || valor === 1 || texto === '1' || texto === 'true') return 1;
      if (valor === false || valor === 0 || texto === '0' || texto === 'false') return 0;
      throw erro400(`${campo.rotulo}: use sim ou não`);
    case 'data':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(Date.parse(`${texto}T00:00:00Z`))) {
        throw erro400(`${campo.rotulo}: data inválida (AAAA-MM-DD)`);
      }
      return texto;
    case 'uf': {
      const uf = texto.toUpperCase();
      if (!UFS.has(uf)) throw erro400(`${campo.rotulo}: UF inválida`);
      return uf;
    }
    case 'cnpj':
      if (!cnpjValido(texto)) throw erro400(campo.rotulo === 'CNPJ' ? 'CNPJ inválido' : `${campo.rotulo}: CNPJ inválido`);
      return formatarCnpj(soDigitos(texto));
    case 'cpf':
      if (!cpfValido(texto)) throw erro400(campo.rotulo === 'CPF' ? 'CPF inválido' : `${campo.rotulo}: CPF inválido`);
      return formatarCpf(soDigitos(texto));
    case 'placa': {
      const placa = normalizarPlaca(texto);
      if (!placa) throw erro400(`${campo.rotulo}: placa inválida (ABC1234 ou ABC1D23)`);
      return placa;
    }
    case 'ncm': {
      const ncm = soDigitos(texto);
      if (ncm.length !== 8) throw erro400(`${campo.rotulo}: NCM tem 8 dígitos`);
      return ncm;
    }
    case 'emails': {
      const lista = [...new Set(texto.toLowerCase().split(/[;,\s]+/).filter(Boolean))];
      const errado = lista.find((email) => !/^[^@<>]+@[^@<>]+\.[^@<>]+$/.test(email));
      if (errado) throw erro400(`${campo.rotulo}: e-mail inválido: ${errado}`);
      const junto = lista.join('; ');
      if (junto.length > campo.max) throw erro400(`${campo.rotulo}: no máximo ${campo.max} caracteres`);
      return junto || null;
    }
    case 'email':
      if (texto.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texto)) throw erro400(`${campo.rotulo}: e-mail inválido`);
      return texto.toLowerCase();
    case 'ref': {
      const id = Number(texto);
      if (!Number.isInteger(id) || id <= 0) throw erro400(`${campo.rotulo}: referência inválida`);
      return id;
    }
    default:
      throw new Error(`tipo de campo desconhecido: ${campo.tipo}`);
  }
}

// ---------------------------------------------------------------------------
// Entidades
// ---------------------------------------------------------------------------

const REGIMES = [
  { valor: 'simples', rotulo: 'Simples Nacional' },
  { valor: 'mei', rotulo: 'MEI' },
  { valor: 'presumido', rotulo: 'Lucro Presumido' },
  { valor: 'real', rotulo: 'Lucro Real' },
];
/** indIEDest da NF-e. */
const INDICADORES_IE = [
  { valor: '1', rotulo: 'Contribuinte ICMS' },
  { valor: '2', rotulo: 'Contribuinte isento' },
  { valor: '9', rotulo: 'Não contribuinte' },
];
const CATEGORIAS_PEDIDO = [
  { valor: 'CXS', rotulo: 'Caixaria (CXS)' },
  { valor: 'PÇS', rotulo: 'Com osso (PÇS)' },
  { valor: 'CHQ', rotulo: 'Charque (CHQ)' },
  { valor: 'SPG', rotulo: 'SPG' },
];
const CNH_CATEGORIAS = ['B', 'C', 'D', 'E', 'AB', 'AC', 'AD', 'AE'].map((valor) => ({ valor, rotulo: valor }));

const texto = (nome, rotulo, extra = {}) => ({ nome, rotulo, tipo: 'texto', ...extra });

/**
 * Cada entidade: tabela, campos editáveis e por quais colunas a busca procura. `unicos` são
 * colunas que não podem repetir entre registros (verificado aqui para dar mensagem clara).
 */
export const ENTIDADES = {
  categorias_preco: {
    tabela: 'cad_categorias_preco',
    rotulo: 'Categoria de preço',
    campos: [
      texto('nome', 'Nome', { obrigatorio: true, max: 80 }),
      texto('descricao', 'Descrição', { max: 300 }),
    ],
    busca: ['nome', 'descricao'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['nome'],
  },
  clientes: {
    tabela: 'cad_clientes',
    rotulo: 'Cliente',
    campos: [
      { nome: 'codigo', rotulo: 'Código (centralizador)', tipo: 'codigo' },
      texto('nome', 'Nome / grupo', { obrigatorio: true, max: 160 }),
      { nome: 'categoria_preco_id', rotulo: 'Categoria de preço', tipo: 'ref', ref: 'categorias_preco' },
      { nome: 'vendedor_id', rotulo: 'Vendedor', tipo: 'ref', ref: 'vendedores' },
      { nome: 'regime_tributario', rotulo: 'Regime tributário', tipo: 'enum', opcoes: REGIMES },
      { nome: 'substituicao_tributaria', rotulo: 'Sujeito a ICMS-ST', tipo: 'booleano' },
      texto('observacao_fiscal', 'Observação fiscal', { max: 500 }),
      { nome: 'limite_credito', rotulo: 'Limite de crédito (R$)', tipo: 'numero', min: 0 },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['codigo', 'nome'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['codigo'],
  },
  lojas: {
    tabela: 'cad_clientes_lojas',
    rotulo: 'Loja / CNPJ',
    campos: [
      { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true },
      { nome: 'codigo', rotulo: 'Código', tipo: 'codigo' },
      texto('nome', 'Nome da loja', { obrigatorio: true, max: 160 }),
      { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj' },
      texto('inscricao_estadual', 'Inscrição estadual', { max: 20 }),
      { nome: 'indicador_ie', rotulo: 'Indicador da IE', tipo: 'enum', opcoes: INDICADORES_IE },
      texto('cidade', 'Cidade', { max: 80 }),
      { nome: 'uf', rotulo: 'UF', tipo: 'uf' },
      texto('prazo_padrao', 'Prazo padrão', { max: 60 }),
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['codigo', 'nome', 'cnpj', 'cidade'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['cnpj'],
  },
  produtos: {
    tabela: 'cad_produtos',
    rotulo: 'Produto',
    campos: [
      { nome: 'codigo', rotulo: 'Código', tipo: 'codigo', obrigatorio: true },
      texto('descricao', 'Descrição', { obrigatorio: true, max: 160 }),
      texto('descricao_completa', 'Descrição completa', { max: 300 }),
      { nome: 'categoria', rotulo: 'Categoria do pedido', tipo: 'enum', opcoes: CATEGORIAS_PEDIDO },
      texto('unidade', 'Unidade de venda', { max: 10 }),
      { nome: 'peso_padrao', rotulo: 'Peso padrão (kg)', tipo: 'numero', min: 0 },
      texto('estado_fisico', 'Estado físico', { max: 40 }),
      texto('linha_marca', 'Linha / marca', { max: 80 }),
      texto('f_s_a', 'F/S/A', { max: 10 }),
      { nome: 'ncm', rotulo: 'NCM', tipo: 'ncm' },
    ],
    busca: ['codigo', 'descricao', 'descricao_completa', 'linha_marca'],
    ordem: 'descricao COLLATE NOCASE',
    unicos: [],
  },
  unidades: {
    tabela: 'cad_unidades',
    rotulo: 'Unidade / planta',
    campos: [
      { nome: 'sigla', rotulo: 'Sigla', tipo: 'codigo', obrigatorio: true, max: 10 },
      texto('nome', 'Nome', { obrigatorio: true, max: 120 }),
      { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj' },
      texto('sif', 'SIF', { max: 20 }),
      texto('cidade', 'Cidade', { max: 80 }),
      { nome: 'uf', rotulo: 'UF', tipo: 'uf' },
      texto('critica', 'Crítica (Emissor)', { max: 10 }),
      { nome: 'emails', rotulo: 'E-mails (separe por ; ou um por linha)', tipo: 'emails', max: 1000 },
      { nome: 'emails_faturamento', rotulo: 'Dados do faturamento: Para', tipo: 'emails', max: 1000 },
      { nome: 'copia_faturamento', rotulo: 'Dados do faturamento: Cc', tipo: 'emails', max: 1000 },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['sigla', 'nome', 'cidade', 'emails'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['sigla', 'cnpj'],
  },
  transportadoras: {
    tabela: 'cad_transportadoras',
    rotulo: 'Transportadora',
    campos: [
      texto('nome', 'Razão social / nome', { obrigatorio: true, max: 160 }),
      { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj' },
      texto('inscricao_estadual', 'Inscrição estadual', { max: 20 }),
      texto('rntrc', 'RNTRC', { max: 20 }),
      texto('cidade', 'Cidade', { max: 80 }),
      { nome: 'uf', rotulo: 'UF', tipo: 'uf' },
      texto('telefone', 'Telefone', { max: 30 }),
      { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['nome', 'cnpj', 'cidade'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['cnpj'],
  },
  motoristas: {
    tabela: 'cad_motoristas',
    rotulo: 'Motorista',
    campos: [
      texto('nome', 'Nome', { obrigatorio: true, max: 120 }),
      { nome: 'cpf', rotulo: 'CPF', tipo: 'cpf' },
      texto('cnh', 'CNH (número)', { max: 20 }),
      { nome: 'cnh_categoria', rotulo: 'Categoria da CNH', tipo: 'enum', opcoes: CNH_CATEGORIAS },
      { nome: 'cnh_validade', rotulo: 'Validade da CNH', tipo: 'data' },
      texto('telefone', 'Telefone', { max: 30 }),
      { nome: 'transportadora_id', rotulo: 'Transportadora', tipo: 'ref', ref: 'transportadoras' },
      { nome: 'placa_padrao', rotulo: 'Placa padrão', tipo: 'placa' },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['nome', 'cpf', 'placa_padrao', 'telefone'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['cpf'],
  },
  rotas: {
    tabela: 'cad_rotas',
    rotulo: 'Rota',
    campos: [
      { nome: 'codigo', rotulo: 'Código', tipo: 'codigo', obrigatorio: true, max: 20 },
      texto('nome', 'Nome', { max: 120 }),
      { nome: 'unidade_id', rotulo: 'Unidade de origem', tipo: 'ref', ref: 'unidades' },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['codigo', 'nome'],
    ordem: 'codigo',
    unicos: ['codigo'],
  },
  vendedores: {
    tabela: 'cad_vendedores',
    rotulo: 'Vendedor',
    campos: [
      texto('nome', 'Nome', { obrigatorio: true, max: 120 }),
      { nome: 'codigo', rotulo: 'Código do representante', tipo: 'codigo' },
      texto('apelido_esc', 'Nome no Emissor (ESC)', { max: 120 }),
      texto('praca', 'Praça', { max: 80 }),
      { nome: 'uf', rotulo: 'UF', tipo: 'uf' },
      texto('telefone', 'Telefone', { max: 30 }),
      { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
      { nome: 'comissao_percentual', rotulo: 'Comissão (%)', tipo: 'numero', min: 0, max: 100 },
      texto('observacao', 'Observação', { max: 500 }),
    ],
    busca: ['nome', 'codigo', 'apelido_esc', 'praca'],
    ordem: 'nome COLLATE NOCASE',
    unicos: ['codigo', 'apelido_esc'],
  },
};

// ---------------------------------------------------------------------------
// Tabelas
// ---------------------------------------------------------------------------

/** Colunas comuns: ativo (exclusão é inativação), origem e chave da carga, datas. */
const COMUNS = `
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  origem TEXT NOT NULL DEFAULT 'manual',
  chave_origem TEXT UNIQUE,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL`;

const SQL_TIPO = { numero: 'REAL', inteiro: 'INTEGER', booleano: 'INTEGER', ref: 'INTEGER' };

export function prepararCadastros(db) {
  for (const entidade of Object.values(ENTIDADES)) {
    const colunas = entidade.campos.map((campo) => {
      const tipo = SQL_TIPO[campo.tipo] ?? 'TEXT';
      const ref = campo.tipo === 'ref' ? ` REFERENCES ${ENTIDADES[campo.ref].tabela}(id)` : '';
      return `${campo.nome} ${tipo}${ref}`;
    });
    db.exec(`CREATE TABLE IF NOT EXISTS ${entidade.tabela} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ${colunas.join(',\n      ')},
      ${COMUNS}
    )`);
    // Colunas novas em versões futuras entram sem recriar a tabela.
    const existentes = new Set(db.prepare(`PRAGMA table_info(${entidade.tabela})`).all().map((c) => c.name));
    for (const campo of entidade.campos) {
      if (!existentes.has(campo.nome)) {
        db.exec(`ALTER TABLE ${entidade.tabela} ADD COLUMN ${campo.nome} ${SQL_TIPO[campo.tipo] ?? 'TEXT'}`);
      }
    }
    for (const coluna of entidade.unicos) {
      db.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS ${entidade.tabela}_${coluna}_unico ON ${entidade.tabela} (${coluna}) WHERE ${coluna} IS NOT NULL`,
      );
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS cad_clientes_lojas_cliente ON cad_clientes_lojas (cliente_id)');
  db.exec('CREATE INDEX IF NOT EXISTS cad_produtos_codigo ON cad_produtos (codigo)');
  return db;
}

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    prepararCadastros(db);
    pronto = true;
  }
  return db;
}

// ---------------------------------------------------------------------------
// Operações
// ---------------------------------------------------------------------------

export function entidade(nome) {
  const config = ENTIDADES[nome];
  if (!config) throw Object.assign(new Error('cadastro desconhecido'), { status: 404 });
  return config;
}

const LIMITE_PADRAO = 100;

/** Lista com busca (todas as palavras em qualquer coluna de busca), filtro de ativos e paginação. */
export function listar(nome, { q = '', ativos = 'sim', limite = LIMITE_PADRAO, pagina = 1, filtros = {} } = {}, db = banco()) {
  const config = entidade(nome);
  const condicoes = [];
  const valores = [];
  if (ativos === 'sim') condicoes.push('ativo = 1');
  else if (ativos === 'nao') condicoes.push('ativo = 0');
  for (const palavra of String(q).trim().split(/\s+/).filter(Boolean).slice(0, 6)) {
    condicoes.push(`(${config.busca.map((coluna) => `${coluna} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    const padrao = `%${palavra.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    valores.push(...config.busca.map(() => padrao));
  }
  for (const [coluna, valor] of Object.entries(filtros)) {
    if (!config.campos.some((campo) => campo.nome === coluna && campo.tipo === 'ref')) continue;
    condicoes.push(`${coluna} = ?`);
    valores.push(Number(valor));
  }
  const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  const tamanho = Math.min(Math.max(Number(limite) || LIMITE_PADRAO, 1), 500);
  const deslocamento = (Math.max(Number(pagina) || 1, 1) - 1) * tamanho;
  const total = db.prepare(`SELECT count(*) n FROM ${config.tabela} ${onde}`).get(...valores).n;
  const itens = db
    .prepare(`SELECT * FROM ${config.tabela} ${onde} ORDER BY ${config.ordem}, id LIMIT ? OFFSET ?`)
    .all(...valores, tamanho, deslocamento)
    .map((linha) => ({ ...linha }));
  return { total, pagina: Math.max(Number(pagina) || 1, 1), limite: tamanho, itens: anotar(nome, itens, db) };
}

/** Dados de leitura que ajudam a tela (contagens e nomes das referências). */
function anotar(nome, itens, db) {
  if (!itens.length) return itens;
  const ids = itens.map((item) => item.id);
  const marcas = ids.map(() => '?').join(',');
  if (nome === 'clientes') {
    const lojas = new Map(
      db
        .prepare(`SELECT cliente_id, count(*) n FROM cad_clientes_lojas WHERE ativo = 1 AND cliente_id IN (${marcas}) GROUP BY cliente_id`)
        .all(...ids)
        .map((linha) => [linha.cliente_id, linha.n]),
    );
    return itens.map((item) => ({ ...item, lojas_ativas: lojas.get(item.id) ?? 0 }));
  }
  if (nome === 'rotas') {
    // Uso real nos pedidos importados (só leitura; nada é gravado no cadastro).
    const uso = db.prepare(
      `SELECT count(*) pedidos, max(ship_date) ultimo_embarque FROM orders WHERE route = ?`,
    );
    const cidades = db.prepare(
      `SELECT count(DISTINCT d.city || '/' || coalesce(d.uf, '')) n
         FROM deliveries d JOIN orders o ON o.id = d.order_id
        WHERE o.route = ? AND d.city IS NOT NULL AND d.name NOT LIKE 'ESC %'`,
    );
    return itens.map((item) => {
      try {
        return { ...item, ...uso.get(item.codigo), cidades: cidades.get(item.codigo).n };
      } catch {
        return item; // banco sem as tabelas de pedidos (testes)
      }
    });
  }
  return itens;
}

export function obter(nome, id, db = banco()) {
  const config = entidade(nome);
  const linha = db.prepare(`SELECT * FROM ${config.tabela} WHERE id = ?`).get(Number(id));
  if (!linha) throw Object.assign(new Error(`${config.rotulo} não encontrado`), { status: 404 });
  const item = anotar(nome, [{ ...linha }], db)[0];
  if (nome === 'clientes') {
    item.lojas = db
      .prepare('SELECT * FROM cad_clientes_lojas WHERE cliente_id = ? ORDER BY ativo DESC, nome COLLATE NOCASE')
      .all(item.id)
      .map((loja) => ({ ...loja }));
  }
  return item;
}

function validar(nome, dados, { parcial, idAtual }, db) {
  const config = entidade(nome);
  const valores = {};
  for (const campo of config.campos) {
    if (parcial && !(campo.nome in dados)) continue;
    const valor = normalizarCampo(campo, dados[campo.nome] ?? (parcial ? undefined : null));
    if (valor === undefined) continue;
    if (campo.tipo === 'ref' && valor != null) {
      const alvo = ENTIDADES[campo.ref];
      if (!db.prepare(`SELECT 1 FROM ${alvo.tabela} WHERE id = ?`).get(valor)) {
        throw erro400(`${campo.rotulo}: registro não encontrado`);
      }
    }
    valores[campo.nome] = valor;
  }
  for (const coluna of config.unicos) {
    const valor = valores[coluna];
    if (valor == null) continue;
    const repetido = db
      .prepare(`SELECT id FROM ${config.tabela} WHERE ${coluna} = ? AND id <> ?`)
      .get(valor, idAtual ?? -1);
    if (repetido) {
      const rotulo = config.campos.find((campo) => campo.nome === coluna)?.rotulo ?? coluna;
      throw Object.assign(new Error(`${rotulo} ${valor} já está em outro cadastro (#${repetido.id})`), { status: 409 });
    }
  }
  return valores;
}

/** Cadastros que as telas de pedido leem em emissor_*: criar, excluir e reativar também valem lá. */
const CADASTROS_DO_PEDIDO = new Set(['lojas', 'produtos', 'unidades']);

function conciliarComPedido(db, nome) {
  if (!CADASTROS_DO_PEDIDO.has(nome)) return;
  marcarBaseAlterada();
  db.exec('BEGIN IMMEDIATE');
  try {
    conciliarCadastros(db);
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

export function criar(nome, dados, db = banco(), agora = new Date().toISOString()) {
  const config = entidade(nome);
  const valores = validar(nome, dados ?? {}, { parcial: false }, db);
  const colunas = [...Object.keys(valores), 'origem', 'criado_em', 'atualizado_em'];
  const resultado = db
    .prepare(`INSERT INTO ${config.tabela} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`)
    .run(...Object.values(valores), 'manual', agora, agora);
  conciliarComPedido(db, nome);
  return obter(nome, resultado.lastInsertRowid, db);
}

/** O que os pedidos leem de cada cadastro: coluna do Cadastros → campo do pedido. */
const DO_PEDIDO = {
  lojas: {
    tipo: 'cliente',
    tabela: 'emissor_clientes',
    campos: { prazo_padrao: 'prazo_padrao', cnpj: 'cnpj', cidade: 'cidade', uf: 'uf', observacao: 'observacao' },
  },
  produtos: {
    tipo: 'produto',
    tabela: 'emissor_produtos',
    campos: { descricao: 'descricao', unidade: 'unidade', peso_padrao: 'peso', categoria: 'categoria' },
  },
};

/** Peso zerado e unidade vazia não substituem o que o pedido usa para calcular. */
const serveAoPedido = (campo, valor) => {
  if (campo === 'peso_padrao') return Number(valor) > 0 && Number(valor) <= 10000;
  return campo !== 'unidade' || Boolean(valor);
};

/**
 * Leva ao pedido o que mudou no cadastro. Só quando o código aponta para um único registro no pedido
 * e para uma única linha ativa no Cadastros: "0" é compartilhado por SEM DESTINO e pelos ESC, e gravar por ele mudaria todos.
 */
function levarAoPedido(db, nome, antes, depois) {
  const destino = DO_PEDIDO[nome];
  if (!destino) return;
  const mudancas = Object.fromEntries(
    Object.entries(destino.campos)
      .filter(([campo]) => (depois[campo] ?? '') !== (antes[campo] ?? '') && serveAoPedido(campo, depois[campo]))
      .map(([campo, noPedido]) => [noPedido, depois[campo] ?? '']),
  );
  const codigo = String(depois.codigo ?? '').trim();
  if (!Object.keys(mudancas).length || !codigo || codigo === '0') return;
  if (!tabelaExiste(db, destino.tabela)) return;
  if (!depois.ativo) return; // linha inativa não fala pelo pedido
  const quantos = (tabela, soAtivos = '') =>
    db.prepare(`SELECT COUNT(*) AS n FROM ${tabela} WHERE codigo = ?${soAtivos}`).get(codigo).n;
  // cópias inativas do código não impedem: vale a única linha ativa
  if (quantos(destino.tabela) !== 1 || quantos(entidade(nome).tabela, ' AND ativo = 1') !== 1) return;
  salvarCadastroDoPedido(db, destino.tipo, codigo, mudancas);
}

export function atualizar(nome, id, dados, db = banco(), agora = new Date().toISOString()) {
  const config = entidade(nome);
  const antes = obter(nome, id, db); // 404 se não existe
  const valores = validar(nome, dados ?? {}, { parcial: true, idAtual: Number(id) }, db);
  if ('ativo' in (dados ?? {})) valores.ativo = normalizarCampo({ rotulo: 'Ativo', tipo: 'booleano', obrigatorio: true }, dados.ativo);
  const colunas = Object.keys(valores);
  if (colunas.length) {
    db.prepare(
      `UPDATE ${config.tabela} SET ${colunas.map((coluna) => `${coluna} = ?`).join(', ')}, atualizado_em = ? WHERE id = ?`,
    ).run(...Object.values(valores), agora, Number(id));
  }
  levarAoPedido(db, nome, antes, obter(nome, id, db));
  conciliarComPedido(db, nome);
  return obter(nome, id, db);
}

/** "Excluir" inativa: o registro some das listas mas continua para o histórico e as referências. */
export function inativar(nome, id, db = banco(), agora = new Date().toISOString()) {
  return atualizar(nome, id, { ativo: 0 }, db, agora);
}

// ---------------------------------------------------------------------------
// Carga a partir dos dados que já existem no banco
// ---------------------------------------------------------------------------

const tabelaExiste = (db, nome) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome));

/** "NOME DO CLIENTE (12345)" → "NOME DO CLIENTE". */
const semCodigo = (nome, codigo) => {
  const limpo = String(nome ?? '').trim();
  const sufixo = ` (${codigo})`;
  return codigo && limpo.endsWith(sufixo) ? limpo.slice(0, -sufixo.length).trim() : limpo;
};
/** O cadastro do Emissor usa "CIDADE" como marcador quando não tem a cidade. */
const cidadeReal = (cidade) => {
  const valor = String(cidade ?? '').trim();
  return valor && valor.toUpperCase() !== 'CIDADE' ? valor : null;
};
const ufReal = (uf) => {
  const valor = String(uf ?? '').trim().toUpperCase();
  return UFS.has(valor) ? valor : null;
};
const vazioParaNulo = (valor) => {
  const texto = String(valor ?? '').trim();
  return texto ? texto : null;
};
const cnpjDaOrigem = (valor) => (cnpjValido(valor) ? formatarCnpj(soDigitos(valor)) : null);
const CATEGORIAS = new Set(CATEGORIAS_PEDIDO.map((opcao) => opcao.valor));

/**
 * Interpreta o nome de um ESC do Emissor: "ESC JBS Natal - Rep Fulano (0)" → praça "JBS Natal",
 * nome "Fulano". Sem " - " o ESC é só a praça e o nome fica o próprio rótulo.
 */
export function lerEsc(rotulo) {
  const base = semCodigo(rotulo, '0').replace(/^ESC\s+/i, '').trim();
  const partes = base.split(/\s+-\s+/);
  if (partes.length < 2) return { praca: base || null, nome: semCodigo(rotulo, '0') };
  const praca = partes[0].trim() || null;
  const nome = partes.slice(1).join(' - ').replace(/^(Rep\.?|Sr\.?|Sra\.?)\s+/i, '').trim();
  return { praca, nome: nome || semCodigo(rotulo, '0') };
}

/**
 * Acrescenta aos cadastros o que existe nas tabelas do Emissor e nos pedidos. Nunca altera nem
 * apaga um registro que já está no cadastro. Devolve quantos registros novos entraram por tabela.
 */
export function importarDadosExistentes(db = banco(), agora = new Date().toISOString()) {
  const resumo = { unidades: 0, produtos: 0, vendedores: 0, clientes: 0, lojas: 0, rotas: 0, atualizados: 0 };
  const inserir = (tabela, chave, valores) => {
    const colunas = [...Object.keys(valores), 'origem', 'chave_origem', 'criado_em', 'atualizado_em'];
    const resultado = db
      .prepare(
        `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})
         ON CONFLICT(chave_origem) DO NOTHING`,
      )
      .run(...Object.values(valores), 'importado', chave, agora, agora);
    return resultado.changes;
  };
  const idPorChave = (tabela, chave) => db.prepare(`SELECT id FROM ${tabela} WHERE chave_origem = ?`).get(chave)?.id ?? null;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (tabelaExiste(db, 'emissor_unidades_carregamento')) {
      for (const u of db.prepare('SELECT sigla, nome, critica FROM emissor_unidades_carregamento').all()) {
        const sigla = String(u.sigla ?? '').trim().toUpperCase();
        if (!sigla || db.prepare('SELECT 1 FROM cad_unidades WHERE sigla = ?').get(sigla)) continue;
        resumo.unidades += inserir('cad_unidades', `emissor:unidade:${sigla}`, {
          sigla,
          nome: vazioParaNulo(u.nome) ?? sigla,
          critica: vazioParaNulo(u.critica),
        });
      }
    }

    if (tabelaExiste(db, 'emissor_produtos')) {
      for (const p of db.prepare('SELECT * FROM emissor_produtos').all()) {
        const codigo = String(p.codigo ?? '').trim().toUpperCase();
        const descricao = vazioParaNulo(p.descricao) ?? vazioParaNulo(p.descricao_completa);
        if (!codigo || !descricao) continue;
        const categoria = String(p.categoria ?? '').trim().toUpperCase();
        const valores = {
          codigo,
          descricao,
          descricao_completa: vazioParaNulo(p.descricao_completa),
          categoria: CATEGORIAS.has(categoria) ? categoria : null,
          unidade: vazioParaNulo(p.unidade),
          peso_padrao: Number.isFinite(p.peso) && p.peso > 0 ? p.peso : null,
          estado_fisico: vazioParaNulo(p.estado_fisico)?.toUpperCase() ?? null,
          linha_marca: vazioParaNulo(p.linha_marca),
          f_s_a: vazioParaNulo(p.f_s_a),
        };
        const existente = db.prepare('SELECT id, origem FROM cad_produtos WHERE codigo = ?').get(codigo);
        if (!existente) {
          resumo.produtos += inserir('cad_produtos', `emissor:produto:${codigo}:${descricao}`, valores);
          continue;
        }
        if (existente.origem !== 'importado') continue;
        const alteracao = db
          .prepare(
            `UPDATE cad_produtos SET
              descricao = ?, descricao_completa = ?, categoria = ?, unidade = ?,
              peso_padrao = ?, estado_fisico = ?, linha_marca = ?, f_s_a = ?,
              chave_origem = ?, atualizado_em = ?
              WHERE id = ?
                AND (
                  descricao IS NOT ? OR descricao_completa IS NOT ? OR categoria IS NOT ?
                  OR unidade IS NOT ? OR peso_padrao IS NOT ? OR estado_fisico IS NOT ?
                  OR linha_marca IS NOT ? OR f_s_a IS NOT ?
                )`,
          )
          .run(
            valores.descricao,
            valores.descricao_completa,
            valores.categoria,
            valores.unidade,
            valores.peso_padrao,
            valores.estado_fisico,
            valores.linha_marca,
            valores.f_s_a,
            `emissor:produto:${codigo}:${descricao}`,
            agora,
            existente.id,
            valores.descricao,
            valores.descricao_completa,
            valores.categoria,
            valores.unidade,
            valores.peso_padrao,
            valores.estado_fisico,
            valores.linha_marca,
            valores.f_s_a,
          );
        resumo.atualizados += alteracao.changes;
      }
    }

    const clientesEmissor = tabelaExiste(db, 'emissor_clientes') ? db.prepare('SELECT * FROM emissor_clientes').all() : [];

    // Vendedores: os ESC do cadastro do Emissor (representantes e praças).
    for (const c of clientesEmissor.filter((linha) => /^ESC\s/i.test(String(linha.nome_formatado ?? '')))) {
      const rotulo = String(c.nome_formatado).trim();
      if (db.prepare('SELECT 1 FROM cad_vendedores WHERE apelido_esc = ?').get(rotulo)) continue;
      const { praca, nome } = lerEsc(rotulo);
      resumo.vendedores += inserir('cad_vendedores', `emissor:esc:${rotulo}`, { nome, apelido_esc: rotulo, praca });
    }

    // Clientes: um por centralizador; cada linha do Emissor é uma loja (CNPJ) dele.
    const limites = new Map(
      tabelaExiste(db, 'emissor_limites_clientes')
        ? db
            .prepare('SELECT codigo_centralizador, centralizador, limite FROM emissor_limites_clientes')
            .all()
            .map((l) => [String(l.codigo_centralizador ?? '').trim(), l])
        : [],
    );
    const grupos = new Map();
    for (const c of clientesEmissor) {
      if (/^ESC\s/i.test(String(c.nome_formatado ?? ''))) continue;
      const codigo = String(c.codigo ?? '').trim();
      if (!codigo) continue;
      const chave = String(c.codigo_centralizador ?? '').trim() || codigo;
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push(c);
    }
    for (const [codigoGrupo, linhas] of grupos) {
      const chaveCliente = `emissor:cliente:${codigoGrupo}`;
      let clienteId = idPorChave('cad_clientes', chaveCliente);
      if (!clienteId && !db.prepare('SELECT 1 FROM cad_clientes WHERE codigo = ?').get(codigoGrupo)) {
        const limite = limites.get(codigoGrupo);
        const principal = linhas.find((linha) => String(linha.codigo).trim() === codigoGrupo) ?? linhas[0];
        resumo.clientes += inserir('cad_clientes', chaveCliente, {
          codigo: codigoGrupo,
          nome: vazioParaNulo(limite?.centralizador) ?? semCodigo(principal.nome_formatado, principal.codigo),
          limite_credito: Number.isFinite(limite?.limite) ? limite.limite : null,
        });
        clienteId = idPorChave('cad_clientes', chaveCliente);
      }
      if (!clienteId) continue; // código já usado por um cliente digitado à mão: não mistura
      for (const linha of linhas) {
        const codigo = String(linha.codigo).trim();
        const cnpj = cnpjDaOrigem(linha.cnpj);
        const nome = semCodigo(linha.nome_formatado, codigo) || codigo;
        if (cnpj && db.prepare('SELECT 1 FROM cad_clientes_lojas WHERE cnpj = ?').get(cnpj)) continue;
        resumo.lojas += inserir('cad_clientes_lojas', `emissor:loja:${codigo}:${cnpj ?? nome}`, {
          cliente_id: clienteId,
          codigo,
          nome,
          cnpj,
          cidade: cidadeReal(linha.cidade),
          uf: ufReal(linha.uf),
          prazo_padrao: vazioParaNulo(linha.prazo_padrao),
          observacao: vazioParaNulo(linha.observacao),
        });
      }
    }

    // Rotas: os códigos de rota que aparecem nos pedidos importados.
    if (tabelaExiste(db, 'orders')) {
      for (const { route } of db.prepare("SELECT DISTINCT route FROM orders WHERE coalesce(route, '') <> ''").all()) {
        const codigo = String(route).trim().toUpperCase();
        if (db.prepare('SELECT 1 FROM cad_rotas WHERE codigo = ?').get(codigo)) continue;
        const unidade = db.prepare('SELECT id FROM cad_unidades WHERE sigla = ?').get(codigo);
        resumo.rotas += inserir('cad_rotas', `pedidos:rota:${codigo}`, { codigo, unidade_id: unidade?.id ?? null });
      }
    }
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
  return resumo;
}

/** Contagem de registros ativos por cadastro (para o resumo da tela). */
export function resumoCadastros(db = banco()) {
  return Object.fromEntries(
    Object.entries(ENTIDADES).map(([nome, config]) => [
      nome,
      db.prepare(`SELECT count(*) n FROM ${config.tabela} WHERE ativo = 1`).get().n,
    ]),
  );
}

/** Na partida do servidor: cria as tabelas e acrescenta o que houver de novo nas fontes. */
export function iniciarCadastros({ log = console.log, db = null, importar = importarDadosExistentes } = {}) {
  // à parte: uma fonte quebrada na carga não pode deixar os destinatários sem preencher
  try {
    semearDestinatarios(db ?? banco());
  } catch (erro) {
    log(`Cadastros: não consegui preencher os destinatários do faturamento (${erro.message}).`);
  }
  try {
    const resumo = importar(db ?? banco());
    const novos = Object.entries(resumo).filter(([, n]) => n > 0);
    if (novos.length) log(`Cadastros: ${novos.map(([nome, n]) => `${n} ${nome}`).join(', ')} acrescentados dos dados existentes.`);
  } catch (erro) {
    log(`Cadastros: não consegui carregar os dados existentes (${erro.message}).`);
  }
}

export { banco as bancoCadastros };
