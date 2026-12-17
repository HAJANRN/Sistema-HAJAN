/**
 * Rotas dos Cadastros Base (ver cadastros.js). Todas passam pelo login de administração do /api.
 *
 * - GET    /api/cadastros/resumo                 quantos registros ativos por cadastro
 * - GET    /api/cadastros/campos                 definição dos campos (a tela monta os formulários)
 * - POST   /api/cadastros/importar               acrescenta o que houver de novo nas fontes
 * - GET    /api/cadastros/:entidade?q=&ativos=sim|nao|todos&pagina=&limite=&cliente_id=
 * - GET    /api/cadastros/:entidade/:id          (clientes vêm com as lojas)
 * - POST   /api/cadastros/:entidade              cria
 * - PATCH  /api/cadastros/:entidade/:id          altera só os campos enviados (ativo reativa)
 * - DELETE /api/cadastros/:entidade/:id          inativa (não apaga)
 */
import express from 'express';
import {
  ENTIDADES,
  atualizar,
  bancoCadastros,
  criar,
  importarDadosExistentes,
  inativar,
  listar,
  obter,
  resumoCadastros,
} from './cadastros.js';

export const router = express.Router();

function tratar(res, erro) {
  if (erro.status) return res.status(erro.status).json({ error: erro.message });
  console.error('cadastros:', erro);
  return res.status(500).json({ error: 'não consegui gravar o cadastro' });
}

const camposPublicos = Object.fromEntries(
  Object.entries(ENTIDADES).map(([nome, config]) => [
    nome,
    {
      rotulo: config.rotulo,
      campos: config.campos.map(({ nome: campo, rotulo, tipo, obrigatorio, opcoes, ref, max, min }) => ({
        nome: campo,
        rotulo,
        tipo,
        obrigatorio: Boolean(obrigatorio),
        ...(opcoes ? { opcoes } : {}),
        ...(ref ? { ref } : {}),
        ...(max != null ? { max } : {}),
        ...(min != null ? { min } : {}),
      })),
    },
  ]),
);

router.get('/resumo', (req, res) => {
  try {
    res.json(resumoCadastros());
  } catch (erro) {
    tratar(res, erro);
  }
});

router.get('/campos', (req, res) => res.json(camposPublicos));

router.post('/importar', (req, res) => {
  try {
    const resultado = importarDadosExistentes(bancoCadastros());
    const { atualizados, ...acrescentados } = resultado;
    res.json({
      acrescentados,
      atualizados,
      resumo: resumoCadastros(),
    });
  } catch (erro) {
    tratar(res, erro);
  }
});

router.get('/:entidade', (req, res) => {
  try {
    const { q, ativos, pagina, limite, ...resto } = req.query;
    res.json(
      listar(req.params.entidade, {
        q: typeof q === 'string' ? q : '',
        ativos: ['sim', 'nao', 'todos'].includes(ativos) ? ativos : 'sim',
        pagina,
        limite,
        filtros: Object.fromEntries(Object.entries(resto).filter(([, valor]) => typeof valor === 'string')),
      }),
    );
  } catch (erro) {
    tratar(res, erro);
  }
});

router.get('/:entidade/:id', (req, res) => {
  try {
    res.json(obter(req.params.entidade, req.params.id));
  } catch (erro) {
    tratar(res, erro);
  }
});

router.post('/:entidade', (req, res) => {
  try {
    res.status(201).json(criar(req.params.entidade, req.body));
  } catch (erro) {
    tratar(res, erro);
  }
});

router.patch('/:entidade/:id', (req, res) => {
  try {
    res.json(atualizar(req.params.entidade, req.params.id, req.body));
  } catch (erro) {
    tratar(res, erro);
  }
});

router.delete('/:entidade/:id', (req, res) => {
  try {
    res.json(inativar(req.params.entidade, req.params.id));
  } catch (erro) {
    tratar(res, erro);
  }
});
