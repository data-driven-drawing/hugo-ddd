// head: <head> の内容(title・lang・meta・link)と、head から参照される URL の検査。
//   既定: 基準と比較対象の head の要約を突き合わせ、差を一覧で出す。
//   head を意図して変える PR は VRT_HEAD_COMPARE=0 で突き合わせを無効にし、期待値を環境変数で指定する(README)。
//   head から参照される同一オリジンの URL が 200 を返すことは、常に検査する。
import { test, expect } from '@playwright/test';
import { need, headExpect } from '../lib/env.mjs';
import { openPage, readHead } from '../lib/page.mjs';
import { summarizeHead, diffHead, manifestRef, normalizeRef, collectHeadUrls, manifestUrls, browserconfigUrls, mapToOrigin } from '../lib/head.mjs';

async function capture(browser, url) {
  const { page, close } = await openPage(browser, url, { width: 1440 });
  try {
    const raw = await readHead(page);
    const selectors = [...headExpect.present, ...headExpect.absent];
    const counts = {};
    for (const sel of selectors) {
      counts[sel] = await page.evaluate((s) => document.head.querySelectorAll(s).length, sel);
    }
    return { raw, counts };
  } finally {
    await close();
  }
}

const compareMode = headExpect.compare;
const hasExpectations =
  headExpect.lang !== null || headExpect.title !== null || headExpect.present.length > 0 || headExpect.absent.length > 0 || headExpect.manifest !== null;

test('head: 基準と比較対象の head の要約が一致する', async ({ browser }) => {
  test.skip(!compareMode, 'VRT_HEAD_COMPARE=0 のため、基準との突き合わせを行わない');
  const [b, t] = await Promise.all([capture(browser, need('base')), capture(browser, need('target'))]);
  const sb = summarizeHead(b.raw);
  const st = summarizeHead(t.raw);
  const diffs = diffHead(sb, st);
  // manifest の有無は VRT_EXPECT_MANIFEST で指定できる。指定があれば、link の突き合わせから manifest の行を外して期待値で判定する
  const filtered = headExpect.manifest ? diffs.filter((d) => !/ manifest -> /.test(d)) : diffs;
  expect(filtered.length, `head に ${filtered.length} 件の差があります\n${filtered.join('\n')}`).toBe(0);
});

test('head: 期待値(lang・title・存在する要素・存在しない要素・manifest)を満たす', async ({ browser }) => {
  test.skip(!hasExpectations, '期待値(VRT_EXPECT_LANG など)が未指定のためスキップ');
  const { raw, counts } = await capture(browser, need('target'));
  const problems = [];
  if (headExpect.lang !== null && raw.lang !== headExpect.lang) {
    problems.push(`html lang: 期待 ${JSON.stringify(headExpect.lang)} / 実測 ${JSON.stringify(raw.lang)}`);
  }
  if (headExpect.title !== null && raw.title !== headExpect.title) {
    problems.push(`title: 期待 ${JSON.stringify(headExpect.title)} / 実測 ${JSON.stringify(raw.title)}`);
  }
  for (const sel of headExpect.present) if (counts[sel] === 0) problems.push(`存在すべき要素がない: ${sel}`);
  for (const sel of headExpect.absent) if (counts[sel] > 0) problems.push(`存在してはならない要素がある: ${sel}(${counts[sel]} 件)`);
  const manifest = manifestRef(raw);
  const want = headExpect.manifest;
  if (want === 'present' && !manifest) problems.push('manifest(link[rel=manifest])がない');
  if (want === 'absent' && manifest) problems.push(`manifest があってはならないが、link[rel=manifest] がある: ${manifest}`);
  if (want && want !== 'present' && want !== 'absent') {
    const expected = normalizeRef(want.startsWith('/') || /^[a-z]+:/i.test(want) ? want : `/${want}`, raw.pageUrl);
    const actual = manifest ? normalizeRef(manifest, raw.pageUrl) : null;
    if (actual !== expected) problems.push(`manifest のパス: 期待 ${expected} / 実測 ${actual ?? '(なし)'}`);
  }
  expect(problems.length, problems.join('\n')).toBe(0);
});

test('head: head から参照される同一オリジンの URL(アイコン・manifest とその中身・og:image など)が 200 を返す', async ({ browser }) => {
  const url = need('target');
  const { page, context, close } = await openPage(browser, url, { width: 1440 });
  try {
    const raw = await readHead(page);
    const origin = new URL(url).origin;
    const urls = collectHeadUrls(raw, origin); // Map<URL, 出どころ>

    const bad = [];
    const check = async (u, from) => {
      try {
        const res = await context.request.get(u, { maxRedirects: 0, timeout: 15000 });
        if (res.status() !== 200) bad.push(`${res.status()}  ${u}  (${from})`);
        return res;
      } catch (e) {
        bad.push(`失敗: ${String(e.message).split('\n')[0]}  ${u}  (${from})`);
        return null;
      }
    };

    const responses = new Map();
    for (const [u, from] of urls) responses.set(u, await check(u, from));

    // manifest と browserconfig.xml の中身
    const extra = [];
    for (const [u, from] of urls) {
      const res = responses.get(u);
      if (!res || res.status() !== 200) continue;
      if (/^link\[rel=(?:.*\s)?manifest(?:\s.*)?\]$/.test(from)) {
        try {
          const manifest = await res.json();
          for (const x of manifestUrls(manifest, u)) extra.push(x);
        } catch (e) {
          bad.push(`manifest が JSON として読めません: ${u}  (${e.message})`);
        }
      }
      if (/browserconfig\.xml$/i.test(new URL(u).pathname)) {
        for (const x of browserconfigUrls(await res.text(), u)) extra.push(x);
      }
    }
    for (const { url: x, from } of extra) {
      const mapped = mapToOrigin(x, origin);
      if (mapped.origin !== origin) continue;
      mapped.hash = '';
      if (!urls.has(mapped.href)) await check(mapped.href, from);
    }

    expect(urls.size, '検査対象の URL が見つかる').toBeGreaterThan(0);
    expect(bad.length, `${bad.length} 件が 200 ではありません\n${bad.sort().join('\n')}`).toBe(0);
  } finally {
    await close();
  }
});

