// links: リンク切れがないか(比較対象に対して実行する)。同一オリジンのみ検査する。
import { test, expect } from '@playwright/test';
import { need, headExpect } from '../lib/env.mjs';
import { openPage } from '../lib/page.mjs';

const CONCURRENCY = 8;

/** a[href] / img[src] / img・source の srcset(全候補) / link[href] / script[src] の URL を絶対 URL にして集める(同一オリジンのみ、# 以降は除く)。 */
function collectUrls(page) {
  return page.evaluate(() => {
    const found = new Map(); // url -> 出どころ(例: "a[href]")
    const add = (raw, from) => {
      if (!raw) return;
      let u;
      try {
        u = new URL(raw, document.baseURI);
      } catch {
        return;
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      u.hash = '';
      if (u.origin !== location.origin) return;
      if (!found.has(u.href)) found.set(u.href, from);
    };
    document.querySelectorAll('a[href]').forEach((el) => add(el.getAttribute('href'), 'a[href]'));
    document.querySelectorAll('img[src]').forEach((el) => add(el.getAttribute('src'), 'img[src]'));
    // <picture> や srcset で実際に選ばれた画像も対象にする
    document.querySelectorAll('img').forEach((el) => add(el.currentSrc, 'img(currentSrc)'));
    // img と <picture> の source の srcset は、ブラウザが選ばなかった候補(2x や別形式)も含めて全候補を対象にする
    document.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
      for (const cand of el.getAttribute('srcset').split(',')) add(cand.trim().split(/\s+/)[0], `${el.tagName.toLowerCase()}[srcset]`);
    });
    document.querySelectorAll('source[src]').forEach((el) => add(el.getAttribute('src'), 'source[src]'));
    document.querySelectorAll('link[href]').forEach((el) => add(el.getAttribute('href'), 'link[href]'));
    document.querySelectorAll('script[src]').forEach((el) => add(el.getAttribute('src'), 'script[src]'));
    return [...found].map(([url, from]) => ({ url, from }));
  });
}

async function statusOf(request, url) {
  try {
    const res = await request.get(url, { maxRedirects: 0, timeout: 15000 });
    return res.status();
  } catch (e) {
    return `失敗: ${String(e.message).split('\n')[0]}`;
  }
}

async function checkAll(request, items) {
  const bad = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        const item = items[next++];
        const status = await statusOf(request, item.url);
        if (status !== 200) bad.push(`${status}  ${item.url}  (${item.from})`);
      }
    })
  );
  return bad.sort();
}

test('links: 読み込み中に同一オリジンの 4xx・5xx がない', async ({ browser }) => {
  const { tracker, close } = await openPage(browser, need('target'), { width: 1440 });
  await close();
  const problems = [
    ...tracker.badResponses.map((r) => `${r.status}  ${r.url}`),
    ...tracker.failedRequests.map((r) => `失敗(${r.failure})  ${r.url}`),
  ];
  expect(problems, problems.join('\n')).toEqual([]);
});

test('links: a[href]・img[src]・srcset の全候補・link[href]・script[src] がすべて 200 を返す', async ({ browser }) => {
  const { page, context, close } = await openPage(browser, need('target'), { width: 1440 });
  try {
    const items = await collectUrls(page);
    expect(items.length, '検査対象の URL が見つかる').toBeGreaterThan(0);
    const bad = await checkAll(context.request, items);
    expect(bad, `${items.length} 件中 ${bad.length} 件が 200 ではありません\n${bad.join('\n')}`).toEqual([]);
  } finally {
    await close();
  }
});

test('links: manifest に書かれた同一オリジンのアイコンがすべて 200 を返す', async ({ browser }) => {
  // manifest を意図して外す PR は VRT_EXPECT_MANIFEST=absent で、この検査を行わない(外れていることは head の検査が確かめる)
  test.skip(headExpect.manifest === 'absent', 'VRT_EXPECT_MANIFEST=absent のためスキップ');
  const { page, context, close } = await openPage(browser, need('target'), { width: 1440 });
  try {
    const manifestUrl = await page.evaluate(() => document.querySelector('link[rel~="manifest"]')?.href ?? null);
    expect(manifestUrl, 'link[rel="manifest"] がある').toBeTruthy();

    const res = await context.request.get(manifestUrl, { timeout: 15000 });
    expect(res.status(), `manifest (${manifestUrl}) の HTTP ステータス`).toBe(200);
    const manifest = await res.json().catch((e) => {
      throw new Error(`manifest が JSON として読めません: ${e.message}`);
    });

    const origin = new URL(manifestUrl).origin;
    const icons = (manifest.icons ?? [])
      .map((icon) => new URL(icon.src, manifestUrl)) // 相対パスは manifest の URL を基準に解決する
      .filter((u) => u.origin === origin)
      .map((u) => ({ url: u.href, from: 'manifest icons' }));
    expect(icons.length, 'manifest に同一オリジンのアイコンがある').toBeGreaterThan(0);

    const bad = await checkAll(context.request, icons);
    expect(bad, `${icons.length} 件中 ${bad.length} 件が 200 ではありません\n${bad.join('\n')}`).toEqual([]);
  } finally {
    await close();
  }
});
