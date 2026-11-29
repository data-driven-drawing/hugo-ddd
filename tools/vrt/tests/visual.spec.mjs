// visual: 全画面スクリーンショットの比較。
//   npm run baseline  → 基準の URL(VRT_BASE_*)でスナップショットを作る(snapshots/ に保存。コミットしない)
//   npm test          → 比較対象の URL(VRT_TARGET_*)をスナップショットと比べる
import { test, expect } from '@playwright/test';
import { WIDTHS, mode, need } from '../lib/env.mjs';
import { openPage } from '../lib/page.mjs';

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
