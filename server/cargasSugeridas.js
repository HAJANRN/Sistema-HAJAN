/**
 * Cruza os pedidos ainda sem unidade (Emp. Filial 28 - MTZ) com o estoque das unidades e sugere as
 * cargas. Função pura: não grava nem altera pedido nenhum.
 *
 * Uma carga = uma data de embarque, uma região, uma temperatura e uma unidade. Cada quilo do estoque
 * é prometido uma vez só, começando pelo embarque mais urgente.
 */
const CAMINHAO = 16000;
const CARRETA = 28000;
/** Abaixo disso só vale a carga que leva tudo o que falta no grupo. */
const CARGA_MINIMA = 1000;
const GRANDE_NATAL = ['NATAL', 'PARNAMIRIM', 'MACAIBA', 'EXTREMOZ'];

const arredondar = (kg) => Math.round(kg * 1000) / 1000;
const temperaturaDe = (descricao) => (/RESFRIAD/i.test(descricao) ? 'RESFRIADO' : 'CONGELADO');
const regiaoDe = (pedido) => (GRANDE_NATAL.includes(pedido.cidade) ? 'Grande Natal' : pedido.cidade || pedido.cliente);

function agrupar(pedidos) {
  const grupos = new Map();
  for (const p of pedidos) {
    for (const item of p.itens) {
      const temperatura = temperaturaDe(item.descricao);
      const regiao = regiaoDe(p);
      const chave = `${p.embarque}|${regiao}|${temperatura}`;
      if (!grupos.has(chave)) grupos.set(chave, { embarque: p.embarque, regiao, temperatura, linhas: [] });
      grupos.get(chave).linhas.push({ numero: p.numero, cliente: p.cliente, codigo: item.codigo, descricao: item.descricao, kg: item.kg });
    }
  }
  return [...grupos.values()].sort((a, b) => a.embarque.localeCompare(b.embarque));
}

/** Estoque que ainda não foi prometido, por unidade, na data que vale para cada embarque. */
function abrirEstoque(linhas) {
  const datas = [...new Set(linhas.map((l) => l.data))].sort();
  const disponivel = new Map(linhas.map((l) => [`${l.data}|${l.unidade}|${l.temperatura}|${l.codigo}`, l.disponibilidade]));
  const usado = new Map();
  return {
    unidades: [...new Set(linhas.map((l) => l.unidade))].sort(),
    previsao: (embarque) => datas.length > 0 && embarque > datas.at(-1),
    saldo(embarque, unidade, temperatura, codigo) {
      if (!datas.length) return 0;
      const data = datas.filter((d) => d <= embarque).at(-1) ?? datas[0];
      // Queda num dia seguinte é carne já comprometida: vale o menor número daqui para a frente.
      const total = Math.min(
        ...datas.filter((d) => d >= data).map((d) => disponivel.get(`${d}|${unidade}|${temperatura}|${codigo}`) ?? 0),
      );
      return Math.max(0, arredondar(total - (usado.get(`${unidade}|${temperatura}|${codigo}`) ?? 0)));
    },
    reservar(unidade, temperatura, codigo, kg) {
      const chave = `${unidade}|${temperatura}|${codigo}`;
      usado.set(chave, arredondar((usado.get(chave) ?? 0) + kg));
    },
  };
}

/** O que esta unidade consegue levar do grupo, até a capacidade (sem reservar nada). */
function montar(grupo, pendentes, estoque, unidade, capacidade) {
  const saldos = new Map();
  const itens = [];
  let kg = 0;
  for (const linha of pendentes) {
    if (!saldos.has(linha.codigo)) saldos.set(linha.codigo, estoque.saldo(grupo.embarque, unidade, grupo.temperatura, linha.codigo));
    const leva = arredondar(Math.min(linha.kg, saldos.get(linha.codigo), capacidade - kg));
    if (leva <= 0) continue;
    saldos.set(linha.codigo, arredondar(saldos.get(linha.codigo) - leva));
    kg = arredondar(kg + leva);
    itens.push({ linha, kg: leva });
  }
  return { unidade, kg, itens };
}

/** Carreta só quando a unidade enche os 28 t; senão caminhão, que pode fechar com o que ela tem. */
function montarNoVeiculo(grupo, pendentes, estoque, unidade) {
  const carreta = montar(grupo, pendentes, estoque, unidade, CARRETA);
  if (carreta.kg >= CARRETA) return { ...carreta, capacidade: CARRETA };
  return { ...montar(grupo, pendentes, estoque, unidade, CAMINHAO), capacidade: CAMINHAO };
}

export function sugerirCargas({ pedidos, linhas }) {
  const filiaisHajan = new Set(pedidos.filter((p) => p.situacao === 'alocado').map((p) => p.filial));
  const estoque = abrirEstoque(linhas);
  const conhecidas = estoque.unidades.filter((u) => filiaisHajan.has(u));
  const outras = estoque.unidades.filter((u) => !filiaisHajan.has(u));
  const cargas = [];
  const faltas = [];

  for (const grupo of agrupar(pedidos.filter((p) => p.situacao === 'mtz' && !p.conferir))) {
    const pendentes = grupo.linhas.map((l) => ({ ...l }));
    for (;;) {
      const restante = arredondar(pendentes.reduce((a, l) => a + l.kg, 0));
      if (restante <= 0) break;
      const melhorDe = (unidades) =>
        unidades
          .map((u) => montarNoVeiculo(grupo, pendentes, estoque, u))
          .filter((c) => c.kg > 0 && (c.kg >= CARGA_MINIMA || c.kg >= restante))
          .sort((a, b) => b.kg - a.kg)[0];
      const escolhida = melhorDe(conhecidas) ?? melhorDe(outras);
      if (!escolhida) break;

      for (const { linha, kg } of escolhida.itens) {
        estoque.reservar(escolhida.unidade, grupo.temperatura, linha.codigo, kg);
        linha.kg = arredondar(linha.kg - kg);
      }
      cargas.push({
        embarque: grupo.embarque,
        regiao: grupo.regiao,
        unidade: escolhida.unidade,
        temperatura: grupo.temperatura,
        capacidade: escolhida.capacidade,
        kg: escolhida.kg,
        fecha: escolhida.kg >= escolhida.capacidade,
        previsao: estoque.previsao(grupo.embarque),
        outraUnidade: !filiaisHajan.has(escolhida.unidade),
        itens: escolhida.itens.map(({ linha, kg }) => ({ numero: linha.numero, cliente: linha.cliente, codigo: linha.codigo, descricao: linha.descricao, kg })),
      });
    }
    for (const l of pendentes) {
      if (l.kg > 0) faltas.push({ embarque: grupo.embarque, ...l });
    }
  }

  return {
    cargas,
    faltas,
    semFilial: pedidos.filter((p) => p.situacao === 'sem-filial'),
    conferir: pedidos.filter((p) => p.situacao === 'mtz' && p.conferir),
  };
}
