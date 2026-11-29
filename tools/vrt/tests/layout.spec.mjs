// layout: 要素の位置と大きさ(bounding box)が基準と一致するか。
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { WIDTHS, bboxTolerance, need } from '../lib/env.mjs';
import { openPage, readBoxes } from '../lib/page.mjs';

const MAX_LINES = 40; // 失敗メッセージに載せる行数の上限(全件は JSON を添付する)

async function capture(browser, url, width) {
  const { page, close } = await openPage(browser, url, { width });
  try {
    return await readBoxes(page);
  } finally {
    await close();
  }
}

const fmt = (b) => (b ? `x=${r(b.x)} y=${r(b.y)} w=${r(b.w)} h=${r(b.h)}` : '(なし)');
const r = (n) => Math.round(n * 100) / 100;

/** 基準と比較対象の差を { selector, order, label, base, actual, kind } の配列にする。 */
function diffBoxes(base, actual, tolerance) {
  const diffs = [];
  for (const selector of Object.keys(base)) {
    const bs = base[selector];
    const ts = actual[selector] ?? [];
    if (bs.length !== ts.length) {
      diffs.push({ selector, order: null, label: '', kind: `個数が違う(基準 ${bs.length} / 実測 ${ts.length})`, base: null, actual: null });
    }
    for (let i = 0; i < Math.min(bs.length, ts.length); i++) {
      const b = bs[i];
      const t = ts[i];
      const off = ['x', 'y', 'w', 'h'].filter((k) => Math.abs(b[k] - t[k]) > tolerance);
      if (off.length) {
        diffs.push({ selector, order: i + 1, label: b.label, kind: `差: ${off.join(',')}`, base: b, actual: t });
      }
    }
  }
  return diffs;
}

function report(diffs) {
  const lines = diffs.slice(0, MAX_LINES).map((d) =>
    d.order === null
      ? `${d.selector}: ${d.kind}`
      : `${d.selector} #${d.order} [${d.label}]  基準 ${fmt(d.base)}  実測 ${fmt(d.actual)}  (${d.kind})`
  );
  if (diffs.length > MAX_LINES) lines.push(`…ほか ${diffs.length - MAX_LINES} 件(全件は test-results/ 以下の layout-diff.json を参照)`);
  return `${diffs.length} 件の要素で位置・大きさが違います(許容差 ${bboxTolerance}px)\n` + lines.join('\n');
}

for (const width of WIDTHS) {
  test(`layout: bounding box が一致する 幅${width}px`, async ({ browser }, testInfo) => {
    const [b, t] = await Promise.all([
      capture(browser, need('base'), width),
      capture(browser, need('target'), width),
    ]);
    const diffs = diffBoxes(b, t, bboxTolerance);
    if (diffs.length) {
      const file = testInfo.outputPath('layout-diff.json'); // test-results/ 以下に全件を保存する
      fs.writeFileSync(file, JSON.stringify(diffs, null, 2));
      await testInfo.attach('layout-diff.json', { path: file, contentType: 'application/json' });
    }
    expect(diffs.length, diffs.length ? report(diffs) : '').toBe(0);
  });
}
