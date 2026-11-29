// lightbox: PhotoSwipe の動作確認(比較対象に対して実行する)。
// v4 と v5 の両方で使えるよう、DOM のクラス名のうち共通のものだけに頼る:
//   開いている間 .pswp.pswp--open、表示中の画像は .pswp__img(プレースホルダーは除く)
import { test, expect } from '@playwright/test';
import { need, aspectTolerance, lightboxSamples } from '../lib/env.mjs';
import { openPage, readGalleries } from '../lib/page.mjs';

const OPEN = '.pswp.pswp--open';

/**
 * 画面中央にある(= 今表示されている) .pswp__img の URL・表示サイズ・実寸の一覧。
 * 隣のスライドやプレースホルダーは含めない。
 */
function visibleImages(page) {
  return page.evaluate(() => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    return [...document.querySelectorAll('.pswp .pswp__img')]
      .filter((img) => !img.classList.contains('pswp__img--placeholder'))
      .map((img) => ({ img, r: img.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0 && r.left < cx && r.right > cx && r.top < cy && r.bottom > cy)
      .map(({ img, r }) => ({
        src: img.currentSrc || img.src,
        w: r.width,
        h: r.height,
        nw: img.naturalWidth,
        nh: img.naturalHeight,
      }));
  });
}

const matches = (fig, srcs) => srcs.some((s) => s.includes(fig.href) || s.includes(fig.hrefAttr));

async function expectShowing(page, fig, what) {
  await expect
    .poll(
      async () => {
        const imgs = await visibleImages(page);
        return { shown: matches(fig, imgs.map((i) => i.src)), srcs: imgs.map((i) => i.src) };
      },
      { message: `${what}: 表示中の .pswp__img に ${fig.hrefAttr} が含まれる`, timeout: 8000 }
    )
    .toMatchObject({ shown: true });
}

/**
 * 表示中の画像の表示上の縦横比が、その画像の実寸(naturalWidth / naturalHeight)の縦横比と合っているか。
 * 開くアニメーションの途中を拾わないよう、2回続けて同じ寸法で測れたときの値で判定する。
 * 合っていれば null、食い違っていれば説明を返す。
 */
async function checkAspect(page, fig, what) {
  if (aspectTolerance === null) return null;
  let prev = null;
  let last = null;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const imgs = (await visibleImages(page)).filter((i) => matches(fig, [i.src]));
    const cur = imgs[0] ?? null;
    if (cur && cur.nw > 0 && cur.nh > 0) {
      last = cur;
      const stable = prev && Math.abs(prev.w - cur.w) < 0.5 && Math.abs(prev.h - cur.h) < 0.5;
      if (stable) break;
    }
    prev = cur && cur.nw > 0 ? cur : null;
    await page.waitForTimeout(150);
  }
  if (!last) return `${what}: 表示中の画像の実寸を読めません(読み込めていない)`;
  const shown = last.w / last.h;
  const natural = last.nw / last.nh;
  const off = Math.abs(shown / natural - 1);
  if (off <= aspectTolerance) return null;
  return (
    `${what}: 表示上の縦横比が実寸と違う ${fig.hrefAttr} ` +
    `表示 ${last.w.toFixed(1)}x${last.h.toFixed(1)}(比 ${shown.toFixed(3)}) / 実寸 ${last.nw}x${last.nh}(比 ${natural.toFixed(3)}) ` +
    `差 ${(off * 100).toFixed(1)}% > 許容 ${(aspectTolerance * 100).toFixed(1)}%`
  );
}

async function expectCaption(page, fig, what) {
  if (!fig.caption) return;
  await expect(
    page.locator('.pswp').getByText(fig.caption).first(),
    `${what}: キャプション「${fig.caption}」が表示される`
  ).toBeVisible({ timeout: 8000 });
}

/** そのギャラリーで確認する figure の番号(ギャラリー内の 0 始まり)。先頭から N 枚、最後の1枚、縦長の最初の1枚。 */
function targetsOf(gallery) {
  const n = gallery.figures.length;
  const picked = new Set();
  for (let i = 0; i < Math.min(n, lightboxSamples); i++) picked.add(i);
  picked.add(n - 1);
  const portrait = gallery.figures.findIndex((f) => f.portrait === true);
  if (portrait !== -1) picked.add(portrait);
  return [...picked].sort((a, b) => a - b);
}

test('lightbox: 各ギャラリーでライトボックスが開き、→ で次へ進み、表示の縦横比が実寸と合い、Esc で閉じる', async ({ browser }) => {
  test.setTimeout(lightboxSamples === Infinity ? 600_000 : 240_000);
  const { page, tracker, close } = await openPage(browser, need('target'), {
    width: 1440,
    disableAnimations: false, // ライブラリ自身のアニメーションに任せる(reducedMotion は有効)
  });
  const failures = [];
  const checked = [];
  try {
    const galleries = await readGalleries(page);
    expect(galleries.length, 'ギャラリー(figure の親要素)が見つかる').toBeGreaterThan(0);

    for (const [g, gallery] of galleries.entries()) {
      const what = `ギャラリー${g + 1}`;
      const targets = targetsOf(gallery);
      let current = -1; // いま開いている figure(ギャラリー内の番号)。閉じていれば -1
      for (const k of targets) {
        const fig = gallery.figures[k];
        const label = `${what} ${k + 1}/${gallery.figures.length}枚目`;
        try {
          await test.step(label, async () => {
            if (current !== -1 && k === current + 1) {
              await page.keyboard.press('ArrowRight');
            } else {
              if (current !== -1) {
                await page.keyboard.press('Escape');
                await expect(page.locator(OPEN), `${label}: Esc で閉じる`).toHaveCount(0, { timeout: 8000 });
              }
              await page.locator('figure').nth(fig.index).locator('img').first().click();
              await expect(page.locator(OPEN), `${label}: .pswp.pswp--open が表示される`).toBeVisible({ timeout: 8000 });
            }
            current = k;
            await expectShowing(page, fig, label);
            await expectCaption(page, fig, label);
            const aspect = await checkAspect(page, fig, label);
            if (aspect) failures.push(aspect); // 縦横比の食い違いは、残りの確認を続けるため記録だけして進む
            checked.push(label);
          });
        } catch (e) {
          failures.push(`${label}: ${String(e.message).split('\n').slice(0, 6).join('\n  ')}`);
          // 次の確認に影響しないよう、状態を戻す
          await page.reload({ waitUntil: 'load' }).catch(() => {});
          current = -1;
        }
      }
      if (current !== -1) {
        try {
          await page.keyboard.press('Escape');
          await expect(page.locator(OPEN), `${what}: Esc で閉じる`).toHaveCount(0, { timeout: 8000 });
        } catch (e) {
          failures.push(`${what}: ${String(e.message).split('\n').slice(0, 4).join('\n  ')}`);
          await page.reload({ waitUntil: 'load' }).catch(() => {});
        }
      }
    }

    // 閉じ終わったあとのエラーも拾うため、少し待つ
    await page.waitForTimeout(300);
    for (const e of tracker.consoleErrors) failures.push(`console error: ${e.text}${e.url ? ` (${e.url})` : ''}`);
    for (const e of tracker.pageErrors) failures.push(`pageerror: ${e.split('\n')[0]}`);
  } finally {
    await close();
  }
  test.info().annotations.push({ type: '確認した枚数', description: `${checked.length} 枚(縦横比の許容 ${aspectTolerance === null ? 'なし(off)' : `${aspectTolerance * 100}%`})` });
  expect(failures.length, `${failures.length} 件\n${failures.join('\n')}`).toBe(0);
});
