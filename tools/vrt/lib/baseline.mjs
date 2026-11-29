// スナップショットがどの基準から作られたかの記録と照合。
//   npm run baseline で snapshots/baseline.json に { source, indexSha256 } を書く。
//   npm test で基準(VRT_BASE_*)が指定されているときは、いまの基準の index.html のハッシュと照合する。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BASELINE_FILE = path.resolve(here, '../snapshots/baseline.json');

/** 基準の識別情報: 接続先(URL またはディレクトリ)と、基準の index.html のハッシュ。 */
export async function identify(side) {
  const res = await fetch(side.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`基準の index.html を取得できません: ${side.url} (HTTP ${res.status})`);
  const body = Buffer.from(await res.arrayBuffer());
  return {
    source: side.dir ? { kind: 'dir', dir: side.dir } : { kind: 'url', url: side.url },
    indexSha256: crypto.createHash('sha256').update(body).digest('hex'),
  };
}

export function writeRecord(record) {
  fs.mkdirSync(path.dirname(BASELINE_FILE), { recursive: true });
  fs.writeFileSync(BASELINE_FILE, JSON.stringify({ ...record, recordedAt: new Date().toISOString() }, null, 2) + '\n');
}

export function readRecord() {
  try {
    return JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

export const describeSource = (s) => (s.kind === 'dir' ? `ディレクトリ ${s.dir}` : `URL ${s.url}`);
