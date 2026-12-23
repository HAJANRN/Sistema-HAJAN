import { resolve } from '../cargas/estimates.js';

/** UF das unidades cujo nome existe em mais de um estado. A confirmar com o usuário. */
const UF_DAS_UNIDADES_AMBIGUAS = { RED: 'PA', CPG: 'MS', CGR: 'MS', PDP: 'MT', RBR: 'AC' };

const normalizar = (texto) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Desossa - Lins" -> LINS; "CAMPO GRANDE - CGR" -> CAMPO GRANDE; "RIO BRANCO II" -> RIO BRANCO. */
function nomeDaCidade(nome) {
  return normalizar(String(nome ?? '').replace(/^\s*desossa\s*-\s*/i, '').replace(/\s+-\s+.*$/, ''))
    .replace(/ (I|II|III)$/, '');
}

/** Cidade e UF de saída de uma unidade de carregamento, pelo nome do cadastro; `null` se não achar. */
export function origemDaUnidade(sigla, nome) {
  const cidade = nomeDaCidade(nome);
  if (!cidade) return null;
  const unica = resolve(cidade, '');
  if (unica) return { cidade, uf: unica.uf };
  const uf = UF_DAS_UNIDADES_AMBIGUAS[String(sigla ?? '').toUpperCase()];
  if (uf && resolve(cidade, uf)) return { cidade, uf };
  return null;
}

/** Preenche cidade/UF onde estão vazios em cad_unidades; devolve quantas unidades atualizou. */
export function preencherOrigemDasUnidades(db) {
  const vazias = db
    .prepare("SELECT sigla, nome FROM cad_unidades WHERE cidade IS NULL OR cidade = ''")
    .all();
  const atualizar = db.prepare(
    "UPDATE cad_unidades SET cidade = ?, uf = ? WHERE sigla = ? AND (cidade IS NULL OR cidade = '')",
  );
  let total = 0;
  for (const unidade of vazias) {
    const origem = origemDaUnidade(unidade.sigla, unidade.nome);
    if (!origem) continue;
    atualizar.run(origem.cidade, origem.uf, unidade.sigla);
    total += 1;
  }
  return total;
}
