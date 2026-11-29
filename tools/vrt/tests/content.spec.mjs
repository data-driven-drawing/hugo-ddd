// content: 文字・構造・画像の対応が基準と一致するか。
import { test, expect } from '@playwright/test';
import { need, expectFigures, ignoreWhitespace } from '../lib/env.mjs';
import { openPage, readGalleries, readOutsideImages, isSubsequence } from '../lib/page.mjs';

// innerText は CSS(display:none や text-transform)に左右されるので、スマホ幅とPC幅の両方で見る
const TEXT_WIDTHS = [360, 1440];

async function capture(browser, url, width) {
  const { page, close } = await openPage(browser, url, { width });
  try {
    return {
      text: (await page.evaluate(() => document.body.innerText)).replace(/\r\n/g, '\n'),
      galleries: await readGalleries(page),
      outside: await readOutsideImages(page),
    };
  } finally {
    await close();
  }
}

/** 空白(U+00A0 を含む)をすべて取り除く。VRT_IGNORE_WHITESPACE=1 のとき、innerText の比較に使う。 */
const squeeze = (s) => s.replace(/[\s ]+/g, '');

const show = (v) => (v === null || v === undefined ? '(なし)' : JSON.stringify(v));

/**
 * ギャラリーごとの figure の並びを比べる。
 *  VRT_EXPECT_FIGURES 未指定: 基準と完全に一致すること
 *  指定あり: 比較対象の並びが、基準の並びから一部を取り除いたもの(順序を保った部分列)であること
 * pick(figure) は比べる値(JSON にできるもの)を返す。問題の一覧を返す。
 */
function compareFigures(b, t, pick, label) {
  const problems = [];
  if (b.galleries.length !== t.galleries.length) {
    return [`ギャラリー(figure の親要素)の数が違う(基準 ${b.galleries.length} / 比較対象 ${t.galleries.length})`];
  }
  b.galleries.forEach((bg, g) => {
    const bs = bg.figures.map((f) => JSON.stringify(pick(f)));
    const ts = t.galleries[g].figures.map((f) => JSON.stringify(pick(f)));
    if (!expectFigures) {
      const n = Math.max(bs.length, ts.length);
      for (let i = 0; i < n; i++) {
        if (bs[i] !== ts[i]) problems.push(`ギャラリー${g + 1} の ${i + 1} 枚目の${label}: 基準 ${bs[i] ?? '(なし)'} / 比較対象 ${ts[i] ?? '(なし)'}`);
      }
    } else if (!isSubsequence(ts, bs)) {
      // 基準にない(または順序が違う)ものを挙げる
      const rest = [...bs];
      ts.forEach((x, i) => {
        const at = rest.indexOf(x);
        if (at === -1) problems.push(`ギャラリー${g + 1} の ${i + 1} 枚目の${label}が基準にない: ${x}`);
        else rest.splice(0, at + 1);
      });
      if (!problems.some((p) => p.startsWith(`ギャラリー${g + 1} `))) {
        problems.push(`ギャラリー${g + 1}: ${label}の並びが、基準の並びから一部を除いたものになっていない\n  基準 ${bs.join(' ')}\n  比較対象 ${ts.join(' ')}`);
      }
    }
  });
  return problems;
}

for (const width of TEXT_WIDTHS) {
  test(`content: body.innerText が一致する 幅${width}px${ignoreWhitespace ? '(空白を除く)' : ''}`, async ({ browser }) => {
    const [b, t] = await Promise.all([
      capture(browser, need('base'), width),
      capture(browser, need('target'), width),
    ]);
    if (ignoreWhitespace) expect(squeeze(t.text)).toBe(squeeze(b.text));
    else expect(t.text).toBe(b.text);
  });
}

test('content: ギャラリーごとの figure の数が一致する', async ({ browser }) => {
  if (expectFigures) {
    // 意図して figure の数を変える PR: 基準との比較は、VRT_EXPECT_FIGURES との照合に置き換える
    const t = await capture(browser, need('target'), 1440);
    expect(t.galleries.map((g) => g.figures.length), 'ギャラリーごとの figure の数(VRT_EXPECT_FIGURES)').toEqual(expectFigures);
    return;
  }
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
  const problems = compareFigures(b, t, (f) => f.caption, 'figcaption');
  expect(problems.length, problems.join('\n')).toBe(0);
});

test('content: figure ごとのリンク先とサムネイルの識別名が基準と一致する', async ({ browser }) => {
  const [b, t] = await Promise.all([
    capture(browser, need('base'), 1440),
    capture(browser, need('target'), 1440),
  ]);
  // リンク先: パス(相対・ルートからの絶対の表記の違いは出ない)。
  // サムネイル: ギャラリーのディレクトリ(thumb/ を除く)+ ファイル名(拡張子と _hu_<ハッシュ> を除く)。
  // img の src・currentSrc・srcset と、<picture> のすべての <source> の srcset の全候補が、同じ1つの識別名になること
  const problems = compareFigures(b, t, (f) => ({ link: f.linkPath, thumb: f.thumbIds.length === 1 ? f.thumbIds[0] : f.thumbIds }), 'リンク先とサムネイル');
  expect(problems.length, `${problems.length} 件の食い違い\n${problems.join('\n')}`).toBe(0);
});

test('content: figure の外の img(タイトル横のアイコンなど)の識別名が基準と一致する', async ({ browser }) => {
  const [b, t] = await Promise.all([
    capture(browser, need('base'), 1440),
    capture(browser, need('target'), 1440),
  ]);
  expect(t.outside, `基準: ${show(b.outside)}`).toEqual(b.outside);
});
