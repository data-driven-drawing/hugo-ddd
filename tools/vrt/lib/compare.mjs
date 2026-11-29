// 高さの違うスクリーンショットを、共通の領域で比べる(ブラウザの canvas を使う。依存を増やさない)。
import fs from 'node:fs';

/** PNG の幅と高さ(IHDR から読む)。 */
export function pngSize(buf) {
  if (buf.length < 24 || buf.toString('latin1', 1, 4) !== 'PNG') throw new Error('PNG として読めません');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export const readPngSize = (file) => pngSize(fs.readFileSync(file));

/**
 * 期待(expected)と実測(actual)の PNG を、幅が同じで高さの差が許容内のとき、上端から短い方の高さまでの領域で比べる。
 * 画素の差の判定は Playwright(pixelmatch)と同じ YIQ の色差で、threshold は 0〜1(小さいほど厳しい)。
 * 戻り値: { diffPixels, total, ratio, diffPng(差分画像の PNG Buffer) }
 */
export async function compareCommonRegion(browser, expected, actual, threshold) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const r = await page.evaluate(
      async ({ e, a, threshold }) => {
        const load = (b64) =>
          new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => res(img);
            img.onerror = () => rej(new Error('画像を読み込めません'));
            img.src = `data:image/png;base64,${b64}`;
          });
        const [ie, ia] = await Promise.all([load(e), load(a)]);
        const w = Math.min(ie.naturalWidth, ia.naturalWidth);
        const h = Math.min(ie.naturalHeight, ia.naturalHeight);
        const pixels = (img) => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          return ctx.getImageData(0, 0, w, h).data;
        };
        const pe = pixels(ie);
        const pa = pixels(ia);
        // pixelmatch の colorDelta(YIQ。透過は白と合成)
        const blend = (c, a) => 255 + (c - 255) * a;
        const delta = (p1, p2, k) => {
          let r1 = p1[k], g1 = p1[k + 1], b1 = p1[k + 2], a1 = p1[k + 3];
          let r2 = p2[k], g2 = p2[k + 1], b2 = p2[k + 2], a2 = p2[k + 3];
          if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0;
          if (a1 < 255) { a1 /= 255; r1 = blend(r1, a1); g1 = blend(g1, a1); b1 = blend(b1, a1); }
          if (a2 < 255) { a2 /= 255; r2 = blend(r2, a2); g2 = blend(g2, a2); b2 = blend(b2, a2); }
          const y = r1 * 0.29889531 + g1 * 0.58662247 + b1 * 0.11448223 - (r2 * 0.29889531 + g2 * 0.58662247 + b2 * 0.11448223);
          const i = r1 * 0.59597799 - g1 * 0.2741761 - b1 * 0.32180189 - (r2 * 0.59597799 - g2 * 0.2741761 - b2 * 0.32180189);
          const q = r1 * 0.21147017 - g1 * 0.52261711 + b1 * 0.31114694 - (r2 * 0.21147017 - g2 * 0.52261711 + b2 * 0.31114694);
          return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q;
        };
        const maxDelta = 35215 * threshold * threshold;
        const out = document.createElement('canvas');
        out.width = w;
        out.height = h;
        const octx = out.getContext('2d');
        const od = octx.createImageData(w, h);
        let diff = 0;
        for (let p = 0; p < w * h; p++) {
          const k = p * 4;
          if (delta(pe, pa, k) > maxDelta) {
            diff++;
            od.data[k] = 255; od.data[k + 1] = 0; od.data[k + 2] = 0; od.data[k + 3] = 255;
          } else {
            const g = Math.round(pa[k] * 0.3 + pa[k + 1] * 0.59 + pa[k + 2] * 0.11 + (255 - (pa[k] * 0.3 + pa[k + 1] * 0.59 + pa[k + 2] * 0.11)) * 0.75);
            od.data[k] = g; od.data[k + 1] = g; od.data[k + 2] = g; od.data[k + 3] = 255;
          }
        }
        octx.putImageData(od, 0, 0);
        return { diff, total: w * h, w, h, diffPng: out.toDataURL('image/png').split(',')[1] };
      },
      { e: expected.toString('base64'), a: actual.toString('base64'), threshold }
    );
    return { diffPixels: r.diff, total: r.total, ratio: r.diff / r.total, width: r.w, height: r.h, diffPng: Buffer.from(r.diffPng, 'base64') };
  } finally {
    await context.close();
  }
}
