import { defineConfig } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { base, target, mode, maxDiffRatio, pixelThreshold, chromiumPath } from './lib/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const shq = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

// VRT_BASE_DIR / VRT_TARGET_DIR が指定された側だけ、静的サーバーを起動する
const webServer = [base, target]
  .filter((s) => s?.dir)
  .map((s) => ({
    command: `node ${shq(path.join(here, 'scripts/serve.mjs'))} ${shq(s.dir)} ${s.port}${s.ignoreCase ? ' 127.0.0.1 --ignore-case' : ''}`,
    url: s.url,
    reuseExistingServer: false, // 別のサーバーが残っていたら、取り違えを防ぐためエラーにする
    timeout: 15_000,
  }));

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  outputDir: './test-results',
  // baseline モードは、いったん snapshots/.pending に書き、すべて成功したときだけ snapshots/ に移す(lib/baseline-reporter.mjs)。
  // 途中で失敗したときに、前のスナップショットと新しいスナップショットが混ざるのを防ぐ
  snapshotDir: mode === 'baseline' ? './snapshots/.pending' : './snapshots',
  snapshotPathTemplate: '{snapshotDir}/{arg}{ext}',
  // baseline モードでは基準からスナップショットを作り直す。
  // 比較モードでは 'none':スナップショットが無いときに実測値を新しい基準として
  // 書き込んでしまう(= 次回から通ってしまう)のを防ぎ、失敗にする。
  updateSnapshots: mode === 'baseline' ? 'all' : 'none',
  timeout: 90_000,
  expect: {
    timeout: 10_000,
    toHaveScreenshot: {
      maxDiffPixelRatio: maxDiffRatio,
      threshold: pixelThreshold,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    },
  },
  fullyParallel: true,
  workers: 4,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
    ...(mode === 'baseline' ? [['./lib/baseline-reporter.mjs']] : []),
  ],
  use: {
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    launchOptions: chromiumPath ? { executablePath: chromiumPath } : {},
  },
  webServer,
});
