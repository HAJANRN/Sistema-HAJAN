import * as XLSX from 'xlsx';
// Dados inventados para as fotos. Nada aqui é de cliente, produto ou pessoa real.
import { DatabaseSync } from 'node:sqlite';

const dia = (depois = 0) => new Date(Date.now() + depois * 86_400_000).toLocaleDateString('sv-SE');

const CLIENTES = [
  ['1001', 'MERCADO EXEMPLO ALFA', 'CAMPINAS', 'SP'],
  ['1002', 'MERCADO EXEMPLO BETA', 'SOROCABA', 'SP'],
  ['1003', 'ATACADO EXEMPLO GAMA', 'SANTOS', 'SP'],
];
const PRODUTOS = [
  ['900001', 'CORTE DIANTEIRO EXEMPLO', 'CXS', 25],
  ['900002', 'CORTE TRASEIRO EXEMPLO', 'CXS', 20],
];

export async function popularDemo(demo) {
  const db = new DatabaseSync(demo.banco);
  db.exec('PRAGMA busy_timeout = 5000'); // o servidor ainda pode estar gravando ao subir
  try {
    const cliente = db.prepare(
      "INSERT INTO emissor_clientes (codigo, nome_formatado, cnpj, prazo_padrao, cidade, uf, status_cliente, codigo_centralizador) VALUES (?, ?, '', '21 dias', ?, ?, 'ATIVO', ?)",
    );
    for (const [codigo, nome, cidade, uf] of CLIENTES) cliente.run(codigo, nome, cidade, uf, codigo);
    const produto = db.prepare(
      'INSERT INTO emissor_produtos (codigo, descricao, produto_pedido, unidade, peso, descricao_completa, categoria) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    for (const [codigo, nome, unidade, peso] of PRODUTOS) produto.run(codigo, nome, nome, unidade, peso, nome, 'CXS');
    db.prepare("INSERT INTO emissor_unidades_carregamento (sigla, nome) VALUES ('EXE', 'UNIDADE EXEMPLO')").run();
  } finally {
    db.close();
  }

  const cookie = await demo.entrar('logistica');
  const emitir = async (numero, embarque, entregas) => {
    const resposta = await fetch(`${demo.url}/api/emissor/pedidos`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        numero,
        categoria: 'CXS',
        unidade: 'EXE - UNIDADE EXEMPLO',
        sigla: 'EXE',
        dataEmissao: dia(),
        dataEmbarque: dia(embarque),
        dataEntrega: dia(embarque + 1),
        entregas: entregas.map(([nome, destino, qtd]) => ({
          cliente: nome,
          destino,
          operacao: 3,
          produtos: PRODUTOS.map(([codigo]) => ({ codigo, qtd })),
        })),
      }),
    });
    if (!resposta.ok) throw new Error(`pedido ${numero}: ${resposta.status} ${await resposta.text()}`);
  };
  await emitir('101', -1, [['MERCADO EXEMPLO ALFA', 'CAMPINAS - SP', 120], ['MERCADO EXEMPLO BETA', 'SOROCABA - SP', 80]]);
  await emitir('102', -1, [['ATACADO EXEMPLO GAMA', 'SANTOS - SP', 200]]);
  await emitir('103', 0, [['MERCADO EXEMPLO BETA', 'SOROCABA - SP', 150]]);

  const json = async (rota, cookieDe, corpo) => {
    const resposta = await fetch(demo.url + rota, {
      method: corpo ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', cookie: cookieDe },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    if (!resposta.ok) throw new Error(`${rota}: ${resposta.status} ${await resposta.text()}`);
    return resposta.json();
  };
  // planilha de estoque inventada, enviada como pelo botão "Enviar planilha de estoque"
  const livro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet([
    ['Data da Disponibilidade', new Date().toLocaleDateString('pt-BR')],
    ['Empresa', 'EXE'],
    ['Produto Código', 'Descrição Produto', 'Disponibilidade', 'Estoque Pronto', 'Carteira Alocada'],
    ...PRODUTOS.map(([codigo, nome], i) => [Number(codigo), nome, 12000 - i * 3500, 15000 - i * 3500, 3000]),
    ['Total Geral', 1],
  ]), 'DISPONIBILIDADE GERAL');
  const envio = await fetch(`${demo.url}/api/estoque/manual`, {
    method: 'POST', headers: { cookie }, body: XLSX.write(livro, { type: 'buffer', bookType: 'xlsb' }),
  });
  if (!envio.ok) throw new Error(`estoque: ${envio.status} ${await envio.text()}`);

  // Cadastros base preenchido a partir das tabelas do emissor, como o botão "Buscar novos no Emissor"
  await json('/api/cadastros/importar', await demo.entrar('administracao'), {});

  const vera = await demo.entrar('vendas');
  const { pessoas } = await json('/api/chat/pessoas', vera);
  const leo = pessoas.find((p) => p.nome === demo.contas.logistica.nome);
  const { id } = await json('/api/chat/conversas', vera, { pessoaId: leo.id });
  await json(`/api/chat/conversas/${id}/mensagens`, vera, { texto: 'Bom dia! O pedido 101 já saiu?' });
  await json(`/api/chat/conversas/${id}/mensagens`, cookie, { texto: 'Saiu cedo, está em rota para Campinas.' });
}
