// content: 文字と構造が基準と一致するか。
import { test, expect } from '@playwright/test';
import { need, expectFigures } from '../lib/env.mjs';
import { openPage, readGalleries } from '../lib/page.mjs';

// innerText は CSS(display:none や text-transform)に左右されるので、スマホ幅とPC幅の両方で見る
const TEXT_WIDTHS = [360, 1440];

async function capture(browser, url, width) {
  const { page, close } = await openPage(browser, url, { width });
  try {
    return {
      text: (await page.evaluate(() => document.body.innerText)).replace(/\r\n/g, '\n'),
      galleries: await readGalleries(page),
    };
  } finally {
    await close();
  }
}

for (const width of TEXT_WIDTHS) {
  test(`content: body.innerText が一致する 幅${width}px`, async ({ browser }) => {
    const [b, t] = await Promise.all([
      capture(browser, need('base'), width),
      capture(browser, need('target'), width),
    ]);
    expect(t.text).toBe(b.text);
  });
}

test('content: ギャラリーごとの figure の数が一致する', async ({ browser }) => {
  const [b, t] = await Promise.all([
    capture(browser, need('base'), 1440),
    capture(browser, need('target'), 1440),
  ]);
  const counts = (c) => c.galleries.map((g) => g.figures.length);
  expect(t.galleries.length, 'ギャラリー(figure の親要素)の数').toBe(b.galleries.length);
  expect(counts(t), 'ギャラリーごとの figure の数').toEqual(counts(b));
});

test('content: figcaption の文字列の並びが一致する', async ({ browser }) => {
  const [b, t] = await Promise.all([
    capture(browser, need('base'), 1440),
    capture(browser, need('target'), 1440),
  ]);
  // figure ごとに caption(なければ null)を並べる。キャプションが別の figure へ移った場合も検出できる
  const captions = (c) => c.galleries.map((g) => g.figures.map((f) => f.caption));
  expect(captions(t)).toEqual(captions(b));
});

test('content: VRT_EXPECT_FIGURES と比較対象の figure の数が一致する', async ({ browser }) => {
  test.skip(!expectFigures, 'VRT_EXPECT_FIGURES が未指定のためスキップ');
  const t = await capture(browser, need('target'), 1440);
  expect(t.galleries.map((g) => g.figures.length)).toEqual(expectFigures);
});
