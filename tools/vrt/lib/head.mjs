// head の要約と、head から参照される URL の収集。
import { productionHosts } from './env.mjs';

// 比較しない link の rel。リソースの読み込み用で、中身は visual・links が検査する。
const SKIP_REL = new Set(['stylesheet', 'preload', 'modulepreload', 'prefetch', 'preconnect', 'dns-prefetch']);

// 値が URL またはパスに見えるか(og:description のように空白を含む文章は除く)
const URLISH = /^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|\/|[\w.-]+\/)[^\s]*$/i;

/** Hugo の fingerprint(`.<sha ハッシュ>.`)と画像処理の `_hu_<ハッシュ>` をファイル名から除く。 */
export function stripHashes(pathname) {
  return pathname.replace(/\.[0-9a-f]{32,}(?=\.[A-Za-z0-9]+$)/, '').replace(/_hu_[0-9a-zA-Z]+(?=\.[A-Za-z0-9]+$)/, '');
}

/**
 * URL またはパスを比較用の文字列にする。
 *  - 同一オリジン(相対・ルートからの絶対のどちらでも)→ ルートからのパス(fingerprint 除去済み)
 *  - それ以外(本番ドメインの絶対 URL や外部ドメイン)→ そのまま
 */
export function normalizeRef(value, pageUrl) {
  if (value == null) return null;
  const v = value.trim();
  if (!URLISH.test(v)) return v;
  let u;
  try {
    u = new URL(v, pageUrl);
  } catch {
    return v;
  }
  if (u.origin === new URL(pageUrl).origin) return stripHashes(u.pathname) + u.search;
  return v;
}

function normalizeViewport(content) {
  // "width=device-width, initial-scale=1.0" と "width=device-width,initial-scale=1" は同じ
  return content
    .split(',')
    .map((kv) => kv.trim())
    .filter(Boolean)
    .map((kv) => {
      const [k, ...rest] = kv.split('=');
      const val = rest.join('=').trim();
      return `${k.trim()}=${val !== '' && Number.isFinite(Number(val)) ? Number(val) : val}`;
    })
    .sort()
    .join(',');
}

/**
 * head の要約: title・lang・meta(name / property と content)・link(rel と href)。
 * 次は差として扱わない: fingerprint 付きのファイル名、パスの表記(相対・ルートからの絶対)、
 * Hugo の generator の meta、stylesheet などリソース読み込み用の link。
 */
export function summarizeHead(raw) {
  const metas = [];
  for (const m of raw.metas) {
    const key = m.name ? `name:${m.name}` : m.property ? `property:${m.property}` : m.httpEquiv ? `http-equiv:${m.httpEquiv}` : null;
    if (!key || m.content == null) continue;
    if (key === 'name:generator') continue;
    const content = key === 'name:viewport' ? normalizeViewport(m.content) : normalizeRef(m.content, raw.pageUrl);
    metas.push(`meta ${key} = ${content}`);
  }
  const links = [];
  for (const l of raw.links) {
    if (!l.rel || l.href == null) continue;
    const rel = l.rel.toLowerCase().split(/\s+/).filter(Boolean).sort();
    if (rel.some((r) => SKIP_REL.has(r))) continue;
    links.push(`link ${rel.join(' ')} -> ${normalizeRef(l.href, raw.pageUrl)}`);
  }
  return { lang: raw.lang, title: raw.title, entries: [...metas, ...links].sort() };
}

/** 2つの要約の差を一覧(文字列の配列)にする。差がなければ空。 */
export function diffHead(base, target) {
  const out = [];
  if (base.lang !== target.lang) out.push(`html lang: 基準 ${JSON.stringify(base.lang)} / 比較対象 ${JSON.stringify(target.lang)}`);
  if (base.title !== target.title) out.push(`title: 基準 ${JSON.stringify(base.title)} / 比較対象 ${JSON.stringify(target.title)}`);
  const count = (list) => list.reduce((m, e) => m.set(e, (m.get(e) ?? 0) + 1), new Map());
  const b = count(base.entries);
  const t = count(target.entries);
  for (const [e, n] of b) if ((t.get(e) ?? 0) < n) out.push(`- 基準にあって比較対象にない: ${e}`);
  for (const [e, n] of t) if ((b.get(e) ?? 0) < n) out.push(`+ 比較対象にだけある: ${e}`);
  return out;
}

/** manifest の link の href(比較用に正規化したもの)。なければ null。 */
export function manifestRef(raw) {
  const l = raw.links.find((x) => x.rel && x.rel.toLowerCase().split(/\s+/).includes('manifest'));
  return l?.href ?? null;
}

/**
 * head から参照される同一オリジンの URL を集める(本番ドメインの絶対 URL は比較対象のオリジンに読み替える)。
 * 戻り値: Map<絶対URL, 出どころ>
 * 対象: すべての link の href、URL に見える meta の content(og:image・msapplication-TileImage など)。
 */
/** 本番ドメインの絶対 URL を、比較対象のオリジンの URL に読み替える。それ以外はそのまま返す。 */
export function mapToOrigin(u, origin) {
  return productionHosts.includes(u.hostname.toLowerCase()) ? new URL(u.pathname + u.search, origin) : u;
}

export function collectHeadUrls(raw, origin) {
  const found = new Map();
  const add = (value, from) => {
    if (value == null) return;
    const v = value.trim();
    if (!URLISH.test(v)) return;
    let u;
    try {
      u = new URL(v, raw.pageUrl);
    } catch {
      return;
    }
    if (!['http:', 'https:'].includes(u.protocol)) return;
    u = mapToOrigin(u, origin);
    if (u.origin !== origin) return;
    u.hash = '';
    if (!found.has(u.href)) found.set(u.href, from);
  };
  for (const l of raw.links) add(l.href, `link[rel=${l.rel ?? ''}]`);
  for (const m of raw.metas) {
    const key = m.name ?? m.property;
    if (key) add(m.content, `meta[${key}]`);
  }
  return found;
}

/** manifest(JSON)の中の、アイコンなどの URL(manifest の URL を基準に解決する)。 */
export function manifestUrls(manifest, manifestUrl) {
  const out = [];
  const push = (src, from) => {
    if (typeof src === 'string') out.push({ url: new URL(src, manifestUrl), from });
  };
  for (const i of manifest.icons ?? []) push(i.src, 'manifest icons');
  for (const s of manifest.screenshots ?? []) push(s.src, 'manifest screenshots');
  for (const sc of manifest.shortcuts ?? []) for (const i of sc.icons ?? []) push(i.src, 'manifest shortcuts');
  return out;
}

/** browserconfig.xml の中の src="…" の URL。 */
export function browserconfigUrls(xml, configUrl) {
  return [...xml.matchAll(/\bsrc\s*=\s*["']([^"']+)["']/g)].map((m) => ({
    url: new URL(m[1], configUrl),
    from: 'browserconfig.xml',
  }));
}
