// ページを開いて「描画が落ち着いた状態」にするための共通処理と、ページから値を読み出す関数。
import { HEIGHT, blockedHosts, extraIgnoreConsole } from './env.mjs';

const KILL_ANIMATIONS = `
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  scroll-behavior: auto !important;
  caret-color: transparent !important;
}`;

export function isBlockedUrl(url) {
  try {
    return blockedHosts.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** 遮断したホストや、既知の無関係なエラーに由来する console / pageerror かどうか。 */
function isIgnorable(text, url = '') {
  if (blockedHosts.some((h) => text.includes(h) || url.includes(h))) return true;
  // Hammer の自動リロード用 WebSocket(ws://…:35353)。配信物に残っているが、配信先には存在しない。
  if (/:35353\b/.test(text) || /:35353\b/.test(url)) return true;
  if (extraIgnoreConsole && (extraIgnoreConsole.test(text) || extraIgnoreConsole.test(url))) return true;
  return false;
}

/**
 * 新しいコンテキストでページを開き、描画が落ち着くまで待つ。
 *  - connect.facebook.net(など VRT_EXTRA_BLOCK_HOSTS)へのリクエストを遮断
 *  - document.fonts.ready を待つ
 *  - 最下部までスクロールして遅延読み込みを済ませ、全 img の読み込み完了を待ってから先頭へ戻る
 *  - disableAnimations が true なら CSS のアニメーションとトランジションを無効にする
 *    (PhotoSwipe の動作確認では、ライブラリ自身のアニメーションに任せるため false にする。
 *     その代わり reducedMotion: 'reduce' は常に有効)
 */
export async function openPage(browser, url, { width, height = HEIGHT, disableAnimations = true }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    colorScheme: 'light',
    locale: 'ja-JP',
    serviceWorkers: 'block',
  });
  await context.route(
    (u) => isBlockedUrl(u.toString()),
    (route) => route.abort('blockedbyclient')
  );

  const page = await context.newPage();
  const origin = new URL(url).origin;
  const tracker = {
    origin,
    consoleErrors: [], // { text, url }
    pageErrors: [], // 文字列
    badResponses: [], // 同一オリジンの 4xx / 5xx
    failedRequests: [], // 同一オリジンで失敗したリクエスト
  };

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const loc = msg.location()?.url ?? '';
    if (isIgnorable(text, loc)) return;
    tracker.consoleErrors.push({ text, url: loc });
  });
  page.on('pageerror', (err) => {
    const text = `${err.name}: ${err.message}\n${err.stack ?? ''}`;
    if (isIgnorable(text)) return;
    tracker.pageErrors.push(text.trim());
  });
  page.on('response', (res) => {
    if (new URL(res.url()).origin === origin && res.status() >= 400) {
      tracker.badResponses.push({ url: res.url(), status: res.status() });
    }
  });
  page.on('requestfailed', (req) => {
    if (new URL(req.url()).origin === origin) {
      tracker.failedRequests.push({ url: req.url(), failure: req.failure()?.errorText ?? 'unknown' });
    }
  });

  const response = await page.goto(url, { waitUntil: 'load' });
  if (!response || !response.ok()) {
    await context.close();
    throw new Error(`${url} を開けません(HTTP ${response?.status() ?? '応答なし'})`);
  }
  await settle(page, { disableAnimations });

  return { context, page, tracker, close: () => context.close() };
}

async function settle(page, { disableAnimations }) {
  if (disableAnimations) await page.addStyleTag({ content: KILL_ANIMATIONS });
  await page.evaluate(() => document.fonts.ready.then(() => true));

  // 最下部までスクロールして遅延読み込みを済ませる
  await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const doc = document.documentElement;
    const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
    let y = 0;
    for (let i = 0; i < 500; i++) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await sleep(60);
      const max = doc.scrollHeight - window.innerHeight;
      if (y >= max) break;
      y = Math.min(y + step, max);
    }
    window.scrollTo({ top: doc.scrollHeight, behavior: 'instant' });
    await sleep(100);
  });

  // すべての img の読み込み完了(成功でも失敗でも)を待つ。20秒で打ち切る
  await page.evaluate(async () => {
    const wait = (img) =>
      new Promise((resolve) => {
        const done = () => resolve();
        if (img.complete && img.naturalWidth > 0) return resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        if (img.complete && img.getAttribute('loading') !== 'lazy') resolve(); // 読み込みに失敗した img
      });
    const all = Promise.all(
      [...document.images].map((img) =>
        wait(img).then(() => img.decode().catch(() => {}))
      )
    );
    await Promise.race([all, new Promise((r) => setTimeout(r, 20000))]);
  });

  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.evaluate(async () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
}

/**
 * ギャラリー = figure の親要素。文書順にまとめる(ID の重複や data-gallery 属性に依存しない)。
 * 戻り値: [{ figures: [{ index, href, hrefAttr, thumb, caption }] }]
 *   index  文書全体の figure の通し番号(page.locator('figure').nth(index) に使う)
 *   caption  figcaption の文字列(空白を詰めたもの)。figcaption がなければ null
 */
export function readGalleries(page) {
  return page.evaluate(() => {
    const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
    const groups = new Map();
    [...document.querySelectorAll('figure')].forEach((fig, index) => {
      const parent = fig.parentElement;
      if (!groups.has(parent)) groups.set(parent, []);
      const a = fig.querySelector('a[href]');
      const img = fig.querySelector('img');
      const cap = fig.querySelector('figcaption');
      groups.get(parent).push({
        index,
        href: a ? a.href : null,
        hrefAttr: a ? a.getAttribute('href') : null,
        thumb: img ? img.getAttribute('src') : null,
        caption: cap ? norm(cap.textContent) : null,
      });
    });
    return [...groups.values()].map((figures) => ({ figures }));
  });
}

export const LAYOUT_SELECTORS = ['h1', 'li', 'p', 'figure', 'figure img', 'figcaption'];

/** セレクタごとに、文書順の bounding box(ページ左上基準)と目印を返す。 */
export function readBoxes(page) {
  return page.evaluate((selectors) => {
    const label = (el) => {
      const src = el.getAttribute('src') ?? el.querySelector('img')?.getAttribute('src');
      if (src) return src.split('/').slice(-2).join('/');
      const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      return t.length > 24 ? t.slice(0, 24) + '…' : t;
    };
    const out = {};
    for (const sel of selectors) {
      out[sel] = [...document.querySelectorAll(sel)].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.left + window.scrollX,
          y: r.top + window.scrollY,
          w: r.width,
          h: r.height,
          label: label(el),
        };
      });
    }
    return out;
  }, LAYOUT_SELECTORS);
}
