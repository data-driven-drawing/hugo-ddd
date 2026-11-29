// 環境変数の読み取り。playwright.config.mjs とすべてのテストが共有する。
import path from 'node:path';

const env = (name) => {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? undefined : v.trim();
};

function num(name, fallback) {
  const raw = env(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${name} は 0 以上の数値で指定してください(指定値: ${raw})`);
  }
  return n;
}

function bool(name, fallback) {
  const raw = env(name);
  if (raw === undefined) return fallback;
  return !['0', 'false', 'no', 'off'].includes(raw.toLowerCase());
}

/**
 * 基準(BASE)または比較対象(TARGET)の接続先を解決する。
 *   VRT_<名>_URL  既に起動しているサーバーの URL
 *   VRT_<名>_DIR  ディレクトリ。scripts/serve.mjs で配信する(URL は 127.0.0.1:<PORT> になる)
 *   VRT_<名>_PORT DIR 配信に使うポート(BASE 既定 4170、TARGET 既定 4171)
 *   VRT_<名>_IGNORE_CASE DIR 配信でファイル名の大文字小文字を区別しない(BASE 既定 true、TARGET 既定 false)
 * どちらも未指定なら null。
 */
function side(name, defaultPort, defaultIgnoreCase) {
  const url = env(`VRT_${name}_URL`);
  const dir = env(`VRT_${name}_DIR`);
  if (url && dir) {
    throw new Error(`VRT_${name}_URL と VRT_${name}_DIR は同時に指定できません。どちらか一方にしてください`);
  }
  if (dir) {
    const port = num(`VRT_${name}_PORT`, defaultPort);
    const ignoreCase = bool(`VRT_${name}_IGNORE_CASE`, defaultIgnoreCase);
    return { url: `http://127.0.0.1:${port}/`, dir: path.resolve(dir), port, ignoreCase };
  }
  if (url) {
    try {
      new URL(url);
    } catch {
      throw new Error(`VRT_${name}_URL が URL として正しくありません: ${url}`);
    }
    return { url, dir: null, port: null, ignoreCase: false };
  }
  return null;
}

export const base = side('BASE', 4170, true);
export const target = side('TARGET', 4171, false);
if (base?.dir && target?.dir && base.port === target.port) {
  throw new Error(`VRT_BASE_PORT と VRT_TARGET_PORT が同じです(${base.port})`);
}

/** 'baseline' ならスナップショットを基準から作る。それ以外は比較対象と照合する。 */
export const mode = env('VRT_MODE') === 'baseline' ? 'baseline' : 'compare';

export const maxDiffRatio = num('VRT_MAX_DIFF_RATIO', 0.001);
export const pixelThreshold = num('VRT_PIXEL_THRESHOLD', 0.1);
export const bboxTolerance = num('VRT_BBOX_TOLERANCE', 0);
export const chromiumPath = env('VRT_CHROMIUM_PATH');

/** "5,11,4,23,11,23" 形式。未指定なら null。 */
export const expectFigures = (() => {
  const raw = env('VRT_EXPECT_FIGURES');
  if (raw === undefined) return null;
  const list = raw.split(',').map((s) => Number(s.trim()));
  if (list.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error(`VRT_EXPECT_FIGURES は "5,11,4,23,11,23" のように整数をカンマ区切りで指定してください(指定値: ${raw})`);
  }
  return list;
})();

/** 遮断するホスト。既定は connect.facebook.net。VRT_EXTRA_BLOCK_HOSTS で追加できる。 */
export const blockedHosts = [
  'connect.facebook.net',
  ...(env('VRT_EXTRA_BLOCK_HOSTS') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
];

/** console error から除外する追加の正規表現(VRT_IGNORE_CONSOLE)。 */
export const extraIgnoreConsole = env('VRT_IGNORE_CONSOLE') ? new RegExp(env('VRT_IGNORE_CONSOLE')) : null;

/** テスト用: 必要な側が指定されていなければ分かりやすいエラーにする。 */
export function need(which) {
  const s = which === 'base' ? base : target;
  if (!s) {
    const N = which === 'base' ? 'BASE' : 'TARGET';
    throw new Error(
      `${which === 'base' ? '基準' : '比較対象'}が指定されていません。VRT_${N}_URL または VRT_${N}_DIR を設定してください(README を参照)`
    );
  }
  return s.url;
}

export const WIDTHS = [360, 480, 481, 767, 768, 1029, 1030, 1440];
export const HEIGHT = 900;
