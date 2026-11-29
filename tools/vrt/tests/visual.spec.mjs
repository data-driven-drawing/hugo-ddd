// visual: 全画面スクリーンショットの比較。
//   npm run baseline  → 基準の URL(VRT_BASE_*)でスナップショットを作る(snapshots/ に保存。コミットしない)。
//                       あわせて、どの基準から作ったか(接続先と index.html のハッシュ)を snapshots/baseline.json に記録する
//   npm test          → 比較対象の URL(VRT_TARGET_*)をスナップショットと比べる。
//                       基準(VRT_BASE_*)も指定されているときは、記録と今の基準が同じものかも確かめる
import { test, expect } from '@playwright/test';
import { WIDTHS, mode, base, need } from '../lib/env.mjs';
import { openPage } from '../lib/page.mjs';
import { identify, writeRecord, readRecord, describeSource } from '../lib/baseline.mjs';

if (mode === 'baseline') {
  test('visual: 基準の識別情報(接続先と index.html のハッシュ)を記録する', async () => {
    need('base');
    const record = await identify(base);
    writeRecord(record);
    test.info().annotations.push({ type: '記録', description: `${describeSource(record.source)} sha256=${record.indexSha256}` });
  });
} else {
  test('visual: スナップショットが、指定された基準から作られたものである', async () => {
    test.skip(!base, '基準(VRT_BASE_*)が未指定のため、スナップショットの出どころを照合できません');
    const recorded = readRecord();
    expect(recorded, 'snapshots/baseline.json がありません。先に npm run baseline を実行してください').not.toBeNull();
    const now = await identify(base);
    expect(
      now.indexSha256,
      `スナップショットは別の基準から作られています。\n  記録: ${describeSource(recorded.source)} sha256=${recorded.indexSha256}\n  いま: ${describeSource(now.source)} sha256=${now.indexSha256}\n  npm run baseline を、いまの基準で実行し直してください`
    ).toBe(recorded.indexSha256);
    if (JSON.stringify(recorded.source) !== JSON.stringify(now.source)) {
      // 一時ディレクトリは取り出すたびに変わる。index.html のハッシュが同じなら同じ基準として扱い、出どころの違いは注記にとどめる
      test.info().annotations.push({ type: '注記', description: `接続先は違うが index.html は同一: 記録 ${describeSource(recorded.source)} / いま ${describeSource(now.source)}` });
    }
  });
}

for (const width of WIDTHS) {
  test(`visual: 全画面スクリーンショット 幅${width}px`, async ({ browser }) => {
    const url = need(mode === 'baseline' ? 'base' : 'target');
    const { page, close } = await openPage(browser, url, { width });
    try {
      await expect(page).toHaveScreenshot(`home-w${width}.png`, { fullPage: true });
    } finally {
      await close();
    }
  });
}
