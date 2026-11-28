import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Vigia de pasta da rede por polling, conferindo um arquivo de cada vez.
 *
 * O chokidar em modo polling deixa um `stat` assíncrono pendente para cada arquivo vigiado. Na
 * pasta do S: isso são milhares de consultas na fila de threads do Node (4 por padrão) — a mesma
 * fila que lê os arquivos da interface e os anexos. Com a rede respondendo em centenas de ms, a
 * fila ficava minutos atrasada e a tela não carregava. Aqui cada rodada faz um `readdir` e os
 * `stat` em sequência, então o vigia nunca ocupa mais de uma thread, e uma rodada só começa
 * depois que a anterior terminou.
 *
 * A primeira rodada só registra o estado atual (a leitura inicial do servidor já importa tudo);
 * a partir da segunda, avisa arquivo novo ou alterado (`aoMudar`) e arquivo que sumiu (`aoSumir`).
 */
export function vigiarPasta(dir, { intervalo, filtro, aoMudar, aoSumir }) {
  let anterior = null;
  let parado = false;
  let timer = null;

  async function rodada() {
    try {
      const entradas = await fs.readdir(dir, { withFileTypes: true });
      const atual = new Map();
      for (const entrada of entradas) {
        if (parado) return;
        if (!entrada.isFile() || !filtro(entrada.name)) continue;
        try {
          const stat = await fs.stat(path.join(dir, entrada.name));
          atual.set(entrada.name, `${Math.floor(stat.mtimeMs)}:${stat.size}`);
        } catch {
          // apagado entre o readdir e o stat: entra como sumido na conferência abaixo
        }
      }
      if (anterior) {
        for (const [nome, marca] of atual) {
          if (anterior.get(nome) !== marca) aoMudar(path.join(dir, nome));
        }
        for (const nome of anterior.keys()) {
          if (!atual.has(nome)) aoSumir?.(path.join(dir, nome));
        }
      }
      anterior = atual;
    } catch {
      // pasta da rede fora do ar: mantém o último estado e tenta na próxima rodada
    } finally {
      if (!parado) timer = setTimeout(rodada, intervalo);
    }
  }

  timer = setTimeout(rodada, 0);
  return {
    close() {
      parado = true;
      if (timer) clearTimeout(timer);
    },
  };
}
