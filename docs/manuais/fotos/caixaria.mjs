import fs from 'node:fs';
import path from 'node:path';
import { montarPdf, paginaPedido } from '../../../tests/jbsPdf.ts';

const relatorio = (dir) => {
  const hoje = new Date().toLocaleDateString('pt-BR');
  const arquivo = path.join(dir, 'pedido-comercial.pdf');
  fs.writeFileSync(arquivo, montarPdf([paginaPedido({
    numero: '80000001', operacao: 3, terceiro: '1001 - MERCADO EXEMPLO ALFA', logistica: '1001 - MERCADO EXEMPLO ALFA',
    escala: '1', unidade: 'EXE', embarque: hoje, entrega: hoje, representante: '1677169 - HAJAN COMERCIO E REPRESENTACOES',
    itens: [['900001', 'CORTE DIANTEIRO EXEMPLO', '100,00', 'CX', '20,00']],
  })]));
  return arquivo;
};

export default [
  {
    nome: 'caixaria', equipe: 'logistica', rota: 'caixaria', altura: 960, recorte: 'main.content',
    preparar: (page, demo) => page.locator('input[type=file]').first().setInputFiles(relatorio(demo.dir)),
    pronto: 'button:has-text("Abrir para conferir e gerar")',
    marcar: ['text=Escolher o relatório', 'input[placeholder^="Buscar unidade"]', 'button:has-text("Abrir para conferir e gerar")', 'button:has-text("Só carregar entregas")', 'main.content >> text=Instruções fechadas', 'main.content >> text=Trocas de carro', 'main.content >> text=Digitar pedido'],
  },
];
