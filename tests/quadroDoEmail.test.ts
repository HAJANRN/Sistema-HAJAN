import assert from 'node:assert/strict';
import { test } from 'node:test';

const { lerQuadroDoEmail } = await import('../server/email/quadroDoEmail.js' as string);

const celula = (t: string, extra = '') => `<td${extra}>${t}</td>`;
const linha = (...c: string[]) => `<tr>${c.join('')}</tr>`;
const QUADRO = `<div>Prezados,</div><table>
${linha(celula('**Unidade Origem'), celula('<b>TUCUMA</b>'))}
${linha(celula('*N° Nota Fiscal'), celula('76618'))}
${linha(celula('*Placa Carreta/Cavalo'), celula('RQE4C92'))}
${linha(celula('*Nome motorista'), celula('JO&Atilde;O ALEX ZARDO'))}
${linha(celula('*Telefone do motorista'), celula('&nbsp;'))}
${linha(celula('*Nome da Transportadora'), celula('SANTOS E GARCIA TRANSPORTES'))}
${linha(celula('*Nome do Cliente'), celula('DISTRIBUIDORA DE CARNES E FRIOS'))}
${linha(celula('*Cidade/UF da Entrega'), celula('IGUATU'), celula('CE'))}
${linha(celula('Transportador Preencher ***Dados Nota Fiscal (Reclamação)', ' colspan=6'))}
${linha(celula('#Falta de Peso'))}
${linha(celula('Peso Total da Falta de Peso'), celula('Qtde PÇS'), celula('Quebra de peso'), celula('Total NF JBS (kg)'), celula('% Quebra Peso'), celula('**Descrição da Ocorrência (reclamação)'))}
${linha(celula('TRASEIRO SERROTE VACA (AVULSA) RESFRIADO'), celula(''), celula('3,800'), celula('679,200'), celula('0,6%'), celula('Quebra de peso (Kg)'))}
${linha(celula('DIANTEIRO COM CUPIM BOI INTEIRO (AVULSO) RESFRIADO'), celula(''), celula('2,950'), celula('427,800'), celula('0,7%'), celula('Quebra de peso (Kg)'))}
${linha(celula('Peso Total da Falta de Peso'), celula('0'), celula('6,8'), celula('1.107,0'), celula('0,6%'), celula('-'))}
</table>`;

test('lê produtos, quebra por item, totais e dados do transporte do quadro', () => {
  const q = lerQuadroDoEmail(QUADRO);
  assert.equal(q.placa, 'RQE4C92');
  assert.equal(q.motorista, 'JOÃO ALEX ZARDO');
  assert.equal(q.transportadora, 'SANTOS E GARCIA TRANSPORTES');
  assert.equal(q.unidade, 'TUCUMA');
  assert.equal(q.cidade, 'IGUATU');
  assert.deepEqual(q.itens, [
    { produto: 'TRASEIRO SERROTE VACA (AVULSA) RESFRIADO', quebra_kg: 3.8, faturado_kg: 679.2, percentual: 0.6 },
    { produto: 'DIANTEIRO COM CUPIM BOI INTEIRO (AVULSO) RESFRIADO', quebra_kg: 2.95, faturado_kg: 427.8, percentual: 0.7 },
  ]);
  assert.deepEqual(q.total, { quebra_kg: 6.8, faturado_kg: 1107, percentual: 0.6 });
});

test('a linha de total não vira item e telefone vazio não vira dado', () => {
  const q = lerQuadroDoEmail(QUADRO);
  assert.equal(q.itens.length, 2);
  assert.equal(q.telefone, undefined);
});

test('e-mail sem o quadro devolve null', () => {
  assert.equal(lerQuadroDoEmail('<p>Segue a CE em anexo.</p>'), null);
  assert.equal(lerQuadroDoEmail(''), null);
  assert.equal(lerQuadroDoEmail(undefined), null);
});

test('quadro sem itens com quebra devolve só os dados do transporte', () => {
  const q = lerQuadroDoEmail(`<table>${linha(celula('*Placa Carreta/Cavalo'), celula('rqe4c92'))}</table>`);
  assert.equal(q.placa, 'RQE4C92');
  assert.deepEqual(q.itens, []);
  assert.equal(q.total, null);
});

test('número ilegível e item sem produto são ignorados; limite de itens', () => {
  const cab = linha(celula('Peso Total da Falta de Peso'), celula('Qtde PÇS'), celula('Quebra de peso'), celula('Total NF JBS (kg)'), celula('% Quebra Peso'));
  const ruins = linha(celula('PRODUTO X'), celula(''), celula('abc'), celula('10,0'), celula('1%')) + linha(celula(''), celula(''), celula('1,0'), celula('10,0'), celula('1%'));
  const muitos = Array.from({ length: 80 }, (_, i) => linha(celula(`P${i}`), celula(''), celula('1,0'), celula('10,0'), celula('10%'))).join('');
  const q = lerQuadroDoEmail(`<table>${cab}${ruins}${muitos}</table>`);
  assert.equal(q.itens.length, 50);
  assert.equal(q.itens[0].produto, 'P0');
});

test('texto escrito entre tags de script ou estilo não vira dado', () => {
  const q = lerQuadroDoEmail(`<style>td{}</style><script>x</script><table>${linha(celula('*Placa Carreta/Cavalo'), celula('ABC1D23'))}</table>`);
  assert.equal(q.placa, 'ABC1D23');
});

test('HTML enorme é cortado e não trava', () => {
  const t0 = Date.now();
  lerQuadroDoEmail('<td>' + 'a'.repeat(5_000_000));
  lerQuadroDoEmail('<tr>'.repeat(200_000));
  assert.ok(Date.now() - t0 < 2000);
});

test('entradas patológicas (muitos "<" sem fechar) rodam em tempo linear', () => {
  const casos = ['<script>'.repeat(50_000), '<'.repeat(400_000), '<td '.repeat(100_000), '<tr><td>'.repeat(40_000), '<style>' + '<td>x</td>'.repeat(40_000)];
  for (const caso of casos) {
    const t0 = Date.now();
    lerQuadroDoEmail(caso);
    assert.ok(Date.now() - t0 < 500, `lento: ${caso.slice(0, 12)}`);
  }
});

test('script e style abertos e fechados somem; o quadro depois deles é lido', () => {
  const html = '<script>var a="<td>*Placa</td>";</script><STYLE>td{}</STYLE><table><tr><td>*Placa Carreta/Cavalo</td><td>ABC1D23</td></tr></table>';
  assert.equal(lerQuadroDoEmail(html).placa, 'ABC1D23');
});
