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

/** URL(または相対パス)のパス部分。オリジンは除く。 */
function pathOf(src) {
  try {
    return decodeURIComponent(new URL(src, 'http://x/').pathname);
  } catch {
    return String(src).split(/[?#]/)[0];
  }
}

/** 拡張子と Hugo の `_hu_<ハッシュ>` を除いたファイル名。 */
const stem = (name) => name.replace(/\.[^.]*$/, '').replace(/_hu_[0-9a-zA-Z]+$/, '');

/**
 * ギャラリーの画像の識別名: ギャラリーのディレクトリ(`thumb/` は除く)+ ファイル名(拡張子と `_hu_<ハッシュ>` を除く)。
 * 例: data/vol1/photo/thumb/03.jpg と data/vol1/photo/03_hu_abc.avif は、どちらも data/vol1/photo/03。
 */
export function imageId(src) {
  if (!src) return null;
  const parts = pathOf(src).split('/').filter(Boolean);
  const name = stem(parts.pop() ?? '');
  return [...parts.filter((d) => d !== 'thumb'), name].join('/');
}

/** ファイル名だけの識別名(ディレクトリを含まない)。figure の外のアイコンなど、移行でディレクトリが変わる画像に使う。 */
export function imageName(src) {
  if (!src) return null;
  return stem(pathOf(src).split('/').pop() ?? '');
}

/** srcset の全候補の URL。 */
export function srcsetUrls(srcset) {
  return (srcset ?? '')
    .split(',')
    .map((c) => c.trim().split(/\s+/)[0])
    .filter(Boolean);
}

/**
 * ギャラリー = figure の親要素。文書順にまとめる(ID の重複や data-gallery 属性に依存しない)。
 * 戻り値: [{ figures: [{ index, href, hrefAttr, linkPath, thumb, thumbIds, portrait, caption }] }]
 *   index     文書全体の figure の通し番号(page.locator('figure').nth(index) に使う)
 *   linkPath  リンク先のパス(オリジンを除く。相対・ルートからの絶対の表記の違いは出ない)
 *   thumb     最初の img の src 属性
 *   thumbIds  サムネイルの識別名(imageId)。img の src・currentSrc・srcset と、<picture> のすべての <source> の srcset の
 *             全候補から作った、重複のない並び。1枚の図が正しければ要素は1つになる
 *   portrait  サムネイルの実寸が縦長なら true(読み込めていなければ null)
 *   caption   figcaption の文字列(空白を詰めたもの)。figcaption がなければ null
 */
export async function readGalleries(page) {
  const raw = await page.evaluate(() => {
    const norm = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
    const groups = new Map();
    [...document.querySelectorAll('figure')].forEach((fig, index) => {
      const parent = fig.parentElement;
      if (!groups.has(parent)) groups.set(parent, []);
      const a = fig.querySelector('a[href]');
      const img = fig.querySelector('img');
      const cap = fig.querySelector('figcaption');
      const refs = [];
      for (const el of fig.querySelectorAll('img, source')) {
        if (el.tagName === 'IMG') {
          refs.push(el.getAttribute('src'), el.currentSrc);
        }
        refs.push(el.getAttribute('srcset'));
      }
      groups.get(parent).push({
        index,
        href: a ? a.href : null,
        hrefAttr: a ? a.getAttribute('href') : null,
        linkPath: a ? new URL(a.href).pathname + new URL(a.href).search : null,
        thumb: img ? img.getAttribute('src') : null,
        refs,
        portrait: img && img.naturalWidth > 0 ? img.naturalHeight > img.naturalWidth : null,
        caption: cap ? norm(cap.textContent) : null,
      });
    });
    return [...groups.values()].map((figures) => ({ figures }));
  });
  for (const g of raw) {
    for (const f of g.figures) {
      // refs の要素は src / currentSrc(1つの URL)か srcset(カンマ区切りの候補)。どちらも srcset の書き方で読める
      const ids = f.refs.flatMap((r) => srcsetUrls(r)).map(imageId);
      f.thumbIds = [...new Set(ids)];
      delete f.refs;
    }
  }
  return raw;
}

/** figure の外にある img のファイル名だけの識別名(文書順)。タイトル横のアイコンなど。 */
export async function readOutsideImages(page) {
  const srcs = await page.evaluate(() =>
    [...document.querySelectorAll('img')].filter((img) => !img.closest('figure')).map((img) => img.getAttribute('src'))
  );
  return srcs.map(imageName);
}

/** 並び a が、並び b から一部を取り除いたもの(順序を保った部分列)かどうか。 */
export function isSubsequence(a, b, same = (x, y) => x === y) {
  let j = 0;
  for (const x of a) {
    while (j < b.length && !same(x, b[j])) j++;
    if (j === b.length) return false;
    j++;
  }
  return true;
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

/** head の生の内容を読む。要約は lib/head.mjs が作る。 */
export function readHead(page) {
  return page.evaluate(() => ({
    pageUrl: location.href,
    lang: document.documentElement.getAttribute('lang'),
    title: document.title,
    metas: [...document.head.querySelectorAll('meta')].map((m) => ({
      name: m.getAttribute('name'),
      property: m.getAttribute('property'),
      httpEquiv: m.getAttribute('http-equiv'),
      charset: m.getAttribute('charset'),
      content: m.getAttribute('content'),
    })),
    links: [...document.head.querySelectorAll('link')].map((l) => ({
      rel: l.getAttribute('rel'),
      href: l.getAttribute('href'),
    })),
  }));
}

/**
 * スクリーンショットを撮る前の健全性の検査。壊れたページ(画像が読み込めていない、同一オリジンのリクエストが失敗している)を
 * スナップショットとして保存したり、比較したりしないために使う。問題があれば Error を投げる。
 */
export async function assertHealthy(page, tracker) {
  const broken = await page.evaluate(() =>
    [...document.images]
      .filter((img) => (img.currentSrc || img.getAttribute('src')) && !(img.complete && img.naturalWidth > 0))
      .map((img) => img.currentSrc || img.getAttribute('src'))
  );
  const problems = [
    ...tracker.badResponses.map((r) => `HTTP ${r.status}  ${r.url}`),
    ...tracker.failedRequests.map((r) => `リクエスト失敗(${r.failure})  ${r.url}`),
    ...broken.map((u) => `画像を読み込めていない(naturalWidth が 0)  ${u}`),
  ];
  if (problems.length) {
    throw new Error(
      `ページが正常に読み込めていないため、スクリーンショットを撮りません(スナップショットも書きません)。${problems.length} 件\n` +
        [...new Set(problems)].slice(0, 30).join('\n')
    );
  }
}
