// node gerar.mjs [adm|logistica] [capítulo…] — junta os capítulos e imprime o PDF em saida/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MANUAIS } from './manuais.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SAIDA = path.join(AQUI, 'saida');

/**
 * Cada capítulo é um fragmento HTML que começa com <h2>. Fotos: src="FOTOS/nome.png".
 * `soDe` limita a lista (usado para gerar uma amostra).
 */
export function montarHtml(id, { pasta = path.join(AQUI, 'capitulos'), soDe } = {}) {
  const manual = MANUAIS[id];
  if (!manual) throw new Error(`manual desconhecido: ${id}`);
  const capitulos = manual.capitulos
    .filter((cap) => !soDe || soDe.includes(cap))
    .map((cap) => {
      const arquivo = path.join(pasta, `${cap}.html`);
      if (!fs.existsSync(arquivo)) throw new Error(`falta o capítulo "${cap}" (${arquivo})`);
      const html = fs.readFileSync(arquivo, 'utf8').replaceAll('{MANUAL}', id).replaceAll('FOTOS/', `${pathToFileURL(path.join(SAIDA, 'fotos'))}/`);
      return { cap, titulo: /<h2>(.*?)<\/h2>/.exec(html)?.[1] ?? cap, html };
    });
  const sumario = capitulos.map((c) => `<li><a href="#${c.cap}">${c.titulo}</a></li>`).join('');
  const corpo = capitulos.map((c) => `<section class="capitulo" id="${c.cap}">${c.html}</section>`).join('\n');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${manual.titulo}</title>
<style>${fs.readFileSync(path.join(AQUI, 'estilo.css'), 'utf8')}</style></head><body>
${capitulos.length > 1 ? `<header class="capa"><p class="marca">Sistemas HAJAN</p><h1>${manual.titulo}</h1><h3>O que tem aqui</h3><ol>${sumario}</ol></header>` : ''}
${corpo}
</body></html>`;
}

async function gerar(id, soDe) {
  const { chromium } = await import('playwright-core');
  fs.mkdirSync(SAIDA, { recursive: true });
  const origem = path.join(SAIDA, `${MANUAIS[id].arquivo}.html`);
  fs.writeFileSync(origem, montarHtml(id, { soDe }));
  const navegador = await chromium.launch({ channel: 'msedge' });
  try {
    const pagina = await navegador.newPage();
    await pagina.goto(pathToFileURL(origem).href, { waitUntil: 'load' });
    const quebradas = await pagina.$$eval('img', (imgs) => imgs.filter((i) => !i.naturalWidth).map((i) => i.src));
    if (quebradas.length) throw new Error(`fotos que faltam:\n${quebradas.join('\n')}`);
    const destino = path.join(SAIDA, `${MANUAIS[id].arquivo}.pdf`);
    await pagina.pdf({
      path: destino,
      format: 'A4',
      printBackground: true,
      margin: { top: '16mm', bottom: '18mm', left: '14mm', right: '14mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#666">${MANUAIS[id].titulo} · <span class="pageNumber"></span></div>`,
    });
    console.log(destino);
  } finally {
    await navegador.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [id, ...soDe] = process.argv.slice(2);
  for (const manual of id ? [id] : Object.keys(MANUAIS)) await gerar(manual, soDe.length ? soDe : undefined);
}
