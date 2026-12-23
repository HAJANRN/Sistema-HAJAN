/**
 * Cadastros de transportadoras e motoristas montados das notas fiscais do Drive.
 * Cria o que falta e só completa campos vazios: nada que a equipe digitou é sobrescrito.
 * O XML não traz o nome do motorista, então o motorista novo entra com um nome provisório
 * ("Motorista CPF 000.000.000-00") para alguém completar depois.
 */
import { cnpjValido, cpfValido, normalizarPlaca, prepararCadastros } from './cadastros.js';

const soDigitos = (texto) => String(texto ?? '').replace(/\D/g, '');
const formatarCnpj = (c) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const formatarCpf = (c) => c.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
export const nomeProvisorio = (cpf) => `Motorista CPF ${formatarCpf(cpf)}`;

/** Notas válidas, da mais antiga para a mais nova: a última de cada chave vence. */
function notasComTransporte(db) {
  return db
    .prepare(
      `SELECT transportadora, transp_cnpj, transp_ie, transp_cidade, transp_uf, cpf_motorista, placa_veiculo
       FROM notas_drive
       WHERE COALESCE(situacao, '') <> 'cancelada' AND (transp_cnpj IS NOT NULL OR cpf_motorista IS NOT NULL)
       ORDER BY COALESCE(emissao, ''), chave`,
    )
    .all();
}

/** Completa só as colunas vazias; devolve true se mudou algo. */
function completar(db, tabela, atual, valores, agora) {
  const vazias = Object.entries(valores).filter(([coluna, valor]) => valor != null && valor !== '' && (atual[coluna] == null || atual[coluna] === ''));
  if (!vazias.length) return false;
  db.prepare(`UPDATE ${tabela} SET ${vazias.map(([c]) => `${c} = ?`).join(', ')}, atualizado_em = ? WHERE id = ?`).run(
    ...vazias.map(([, v]) => v),
    agora,
    atual.id,
  );
  return true;
}

function inserir(db, tabela, valores, agora) {
  const colunas = [...Object.keys(valores), 'origem', 'criado_em', 'atualizado_em'];
  return db
    .prepare(`INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`)
    .run(...Object.values(valores), 'notas', agora, agora).lastInsertRowid;
}

function sincronizarTransportadoras(db, notas, agora) {
  const porCnpj = new Map();
  for (const n of notas) {
    const cnpj = soDigitos(n.transp_cnpj);
    if (cnpj.length === 14 && cnpjValido(cnpj) && n.transportadora) porCnpj.set(cnpj, n);
  }
  const resumo = { criadas: 0, atualizadas: 0 };
  const ids = new Map();
  for (const [cnpj, n] of porCnpj) {
    const valores = {
      nome: String(n.transportadora).trim().slice(0, 160),
      cnpj: formatarCnpj(cnpj),
      inscricao_estadual: n.transp_ie ? String(n.transp_ie).slice(0, 20) : null,
      cidade: n.transp_cidade ? String(n.transp_cidade).slice(0, 80) : null,
      uf: n.transp_uf ? String(n.transp_uf).toUpperCase() : null,
    };
    const atual = db.prepare('SELECT * FROM cad_transportadoras WHERE cnpj = ?').get(valores.cnpj);
    if (atual) {
      if (completar(db, 'cad_transportadoras', atual, valores, agora)) resumo.atualizadas += 1;
      ids.set(cnpj, atual.id);
    } else {
      ids.set(cnpj, Number(inserir(db, 'cad_transportadoras', valores, agora)));
      resumo.criadas += 1;
    }
  }
  return { resumo, ids };
}

function sincronizarMotoristas(db, notas, idsTransportadora, agora) {
  const porCpf = new Map();
  for (const n of notas) {
    const cpf = soDigitos(n.cpf_motorista);
    if (cpf.length === 11 && cpfValido(cpf)) porCpf.set(cpf, n);
  }
  const resumo = { criados: 0, atualizados: 0 };
  for (const [cpf, n] of porCpf) {
    const valores = {
      cpf: formatarCpf(cpf),
      placa_padrao: normalizarPlaca(n.placa_veiculo) || null,
      transportadora_id: idsTransportadora.get(soDigitos(n.transp_cnpj)) ?? null,
    };
    const atual = db.prepare('SELECT * FROM cad_motoristas WHERE cpf = ?').get(valores.cpf);
    if (atual) {
      if (completar(db, 'cad_motoristas', atual, valores, agora)) resumo.atualizados += 1;
    } else {
      inserir(db, 'cad_motoristas', { nome: nomeProvisorio(cpf), ...valores }, agora);
      resumo.criados += 1;
    }
  }
  return resumo;
}

/** Atualiza os cadastros com as notas já gravadas em notas_drive. */
export function cadastrosDasNotas(db, agora = new Date().toISOString()) {
  prepararCadastros(db);
  const notas = notasComTransporte(db);
  db.exec('BEGIN');
  try {
    const { resumo: transportadoras, ids } = sincronizarTransportadoras(db, notas, agora);
    const motoristas = sincronizarMotoristas(db, notas, ids, agora);
    db.exec('COMMIT');
    return { transportadoras, motoristas };
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}
