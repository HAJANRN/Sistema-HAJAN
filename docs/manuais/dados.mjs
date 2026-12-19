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
}
