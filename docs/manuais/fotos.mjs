// node fotos.mjs [capítulo…] — sobe a demonstração, fotografa as telas de fotos/*.mjs e grava em saida/fotos/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DESTINO = path.join(AQUI, 'saida', 'fotos');

/** Desenha 1, 2, 3… no canto de cada elemento. Seletor sem elemento visível é erro. */
export async function marcar(page, seletores) {
  await page.evaluate(() => document.querySelectorAll('[data-marca]').forEach((m) => m.remove()));
  for (const [i, seletor] of seletores.entries()) {
    const alvo = page.locator(seletor).first();
    if (!(await alvo.isVisible())) throw new Error(`marcação sem elemento na tela: ${seletor}`);
    const caixa = await alvo.boundingBox();
    await page.evaluate(
      ({ n, x, y, largura, altura }) => {
        const contorno = document.createElement('div');
        contorno.setAttribute('data-marca', n);
        contorno.style.cssText = `position:absolute;left:${x + scrollX - 3}px;top:${y + scrollY - 3}px;width:${largura + 6}px;height:${altura + 6}px;border:3px solid #c0272d;border-radius:8px;z-index:2147483647;pointer-events:none;box-sizing:border-box`;
        const numero = document.createElement('span');
        numero.textContent = n;
        numero.style.cssText = `position:absolute;left:${x < 14 ? 0 : -13}px;top:${y < 14 ? 0 : -13}px;width:24px;height:24px;border-radius:12px;background:#c0272d;color:#fff;font:700 14px/24px sans-serif;text-align:center`;
        contorno.append(numero);
        document.body.append(contorno);
      },
      { n: i + 1, x: caixa.x, y: caixa.y, largura: caixa.width, altura: caixa.height },
    );
  }
}

async function fotografar(capitulos) {
  const { iniciarDemo } = await import('./demo.mjs');
  const { popularDemo } = await import('./dados.mjs');
  const pasta = path.join(AQUI, 'fotos');
  const nomes = capitulos.length ? capitulos : fs.readdirSync(pasta).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4));
  fs.mkdirSync(DESTINO, { recursive: true });
  const demo = await iniciarDemo();
  let navegador;
  try {
    await popularDemo(demo);
    navegador = await chromium.launch({ channel: 'msedge' });
    for (const cap of nomes) {
      const { default: fotos } = await import(pathToFileURL(path.join(pasta, `${cap}.mjs`)));
      for (const foto of fotos) {
        const contexto = await navegador.newContext({ viewport: { width: 1366, height: 768 }, locale: 'pt-BR', serviceWorkers: 'block' });
        try {
          if (foto.equipe) {
            const [nome, valor] = (await demo.entrar(foto.equipe)).split(/=(.*)/s);
            await contexto.addCookies([{ name: nome, value: valor, url: demo.url }]);
          }
          if (foto.rota) await contexto.addInitScript((rota) => localStorage.setItem('hajan-rota', rota), foto.rota);
          const page = await contexto.newPage();
          // altura da janela perto da altura da tela: sem rolagem, o cabeçalho fixo não cobre a foto
          if (foto.altura) await page.setViewportSize({ width: 1366, height: foto.altura });
          page.setDefaultTimeout(10_000);
          await page.goto(demo.url);
          await foto.preparar?.(page, demo);
          await page.locator(foto.pronto).first().waitFor();
          await page.waitForTimeout(400);
          await marcar(page, foto.marcar);
          const arquivo = path.join(DESTINO, `${foto.nome}.png`);
          if (foto.recorte) await page.locator(foto.recorte).first().screenshot({ path: arquivo });
          else await page.screenshot({ path: arquivo });
          console.log(foto.nome);
        } catch (erro) {
          throw new Error(`foto ${foto.nome}: ${erro.message}`);
        } finally {
          await contexto.close();
        }
      }
    }
  } finally {
    await navegador?.close();
    await demo.parar();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await fotografar(process.argv.slice(2));
