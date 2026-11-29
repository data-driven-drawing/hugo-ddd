// lightbox: PhotoSwipe の動作確認(比較対象に対して実行する)。
// v4 と v5 の両方で使えるよう、DOM のクラス名のうち共通のものだけに頼る:
//   開いている間 .pswp.pswp--open、表示中の画像は .pswp__img(プレースホルダーは除く)
import { test, expect } from '@playwright/test';
import { need } from '../lib/env.mjs';
import { openPage, readGalleries } from '../lib/page.mjs';

const OPEN = '.pswp.pswp--open';

/** 画面中央にある(= 今表示されている) .pswp__img の URL の一覧。隣のスライドやプレースホルダーは含めない。 */
function visibleImageSrcs(page) {
  return page.evaluate(() => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    return [...document.querySelectorAll('.pswp .pswp__img')]
      .filter((img) => !img.classList.contains('pswp__img--placeholder'))
      .filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left < cx && r.right > cx && r.top < cy && r.bottom > cy;
      })
      .map((img) => img.currentSrc || img.src);
  });
}

async function expectShowing(page, fig, what) {
  await expect
    .poll(
      async () => {
        const srcs = await visibleImageSrcs(page);
        return { shown: srcs.some((s) => s.includes(fig.href) || s.includes(fig.hrefAttr)), srcs };
      },
      { message: `${what}: 表示中の .pswp__img に ${fig.hrefAttr} が含まれる`, timeout: 8000 }
    )
    .toMatchObject({ shown: true });
}

async function expectCaption(page, fig, what) {
  if (!fig.caption) return;
  await expect(
    page.locator('.pswp').getByText(fig.caption).first(),
    `${what}: キャプション「${fig.caption}」が表示される`
  ).toBeVisible({ timeout: 8000 });
}

test('lightbox: 各ギャラリーでライトボックスが開き、→ で次へ、Esc で閉じる', async ({ browser }) => {
  test.setTimeout(240_000);
  const { page, tracker, close } = await openPage(browser, need('target'), {
    width: 1440,
    disableAnimations: false, // ライブラリ自身のアニメーションに任せる(reducedMotion は有効)
  });
  const failures = [];
  try {
    const galleries = await readGalleries(page);
    expect(galleries.length, 'ギャラリー(figure の親要素)が見つかる').toBeGreaterThan(0);

    for (const [g, gallery] of galleries.entries()) {
      const what = `ギャラリー${g + 1}`;
      const [first, second] = gallery.figures;
      try {
        await test.step(what, async () => {
          await page.locator('figure').nth(first.index).locator('img').first().click();
          await expect(page.locator(OPEN), `${what}: .pswp.pswp--open が表示される`).toBeVisible({ timeout: 8000 });
          await expectShowing(page, first, `${what} 1枚目`);
          await expectCaption(page, first, `${what} 1枚目`);

          if (second) {
            await page.keyboard.press('ArrowRight');
            await expectShowing(page, second, `${what} 2枚目`);
            await expectCaption(page, second, `${what} 2枚目`);
          }

          await page.keyboard.press('Escape');
          await expect(page.locator(OPEN), `${what}: Esc で閉じる`).toHaveCount(0, { timeout: 8000 });
        });
      } catch (e) {
        failures.push(`${what}: ${String(e.message).split('\n').slice(0, 6).join('\n  ')}`);
        // 次のギャラリーに影響しないよう、状態を戻す
        await page.reload({ waitUntil: 'load' }).catch(() => {});
      }
    }

    // 閉じ終わったあとのエラーも拾うため、少し待つ
    await page.waitForTimeout(300);
    for (const e of tracker.consoleErrors) failures.push(`console error: ${e.text}${e.url ? ` (${e.url})` : ''}`);
    for (const e of tracker.pageErrors) failures.push(`pageerror: ${e.split('\n')[0]}`);
  } finally {
    await close();
  }
  expect(failures, failures.join('\n')).toEqual([]);
});
