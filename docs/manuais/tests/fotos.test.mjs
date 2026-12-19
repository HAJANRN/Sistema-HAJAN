import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { marcar } from '../fotos.mjs';

test('marcação sem elemento na tela é erro', async () => {
  const navegador = await chromium.launch({ channel: 'msedge' });
  try {
    const page = await navegador.newPage();
    await page.setContent('<button id="a">A</button>');
    await marcar(page, ['#a']);
    assert.equal(await page.locator('[data-marca]').count(), 1);
    await assert.rejects(marcar(page, ['#sumiu']), /#sumiu/);
  } finally {
    await navegador.close();
  }
});
