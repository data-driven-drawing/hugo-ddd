#!/usr/bin/env node
// node:http だけで書いた静的ファイルサーバー。
// 使い方: node scripts/serve.mjs <ディレクトリ> <ポート> [ホスト(既定 127.0.0.1)] [--ignore-case]
//   --ignore-case  ファイル名の大文字小文字を区別せずに探す(完全一致があればそれを優先)。
//                  公開中のサイトは大文字小文字を区別しないサーバーで動いているため、基準の配信にはこれを使う。
// "/" と末尾が "/" のパスは、その下の index.html を返す。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const ignoreCase = args.includes('--ignore-case');
const [dirArg, portArg, hostArg = '127.0.0.1'] = args.filter((a) => !a.startsWith('--'));
if (!dirArg || !portArg) {
  console.error('使い方: node scripts/serve.mjs <ディレクトリ> <ポート> [ホスト]');
  process.exit(2);
}
const root = path.resolve(dirArg);
const port = Number(portArg);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`ポートが正しくありません: ${portArg}`);
  process.exit(2);
}
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`ディレクトリがありません: ${root}`);
  process.exit(2);
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

/** ルートからの相対パスを、大文字小文字を無視して実在するパスに解決する。見つからなければ null。 */
function resolveIgnoringCase(rel) {
  let cur = root;
  for (const seg of rel.split(path.sep).filter(Boolean)) {
    let names;
    try {
      names = fs.readdirSync(cur);
    } catch {
      return null;
    }
    const hit = names.includes(seg) ? seg : names.find((n) => n.toLowerCase() === seg.toLowerCase());
    if (!hit) return null;
    cur = path.join(cur, hit);
  }
  return cur;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Bad Request');
  }
  if (pathname.includes('\0')) return send(res, 400, 'Bad Request');

  // ルートの外へ出るパスは拒否する
  let file = path.join(root, pathname);
  if (file !== root && !file.startsWith(root + path.sep)) {
    return send(res, 403, 'Forbidden');
  }

  if (ignoreCase && !fs.existsSync(file)) {
    file = resolveIgnoringCase(path.relative(root, file)) ?? file;
  }

  let stat;
  try {
    stat = fs.statSync(file);
    if (stat.isDirectory()) {
      if (!pathname.endsWith('/')) {
        return send(res, 301, '', { Location: pathname + '/' });
      }
      const index = path.join(file, 'index.html');
      file = ignoreCase && !fs.existsSync(index) ? (resolveIgnoringCase(path.relative(root, index)) ?? index) : index;
      stat = fs.statSync(file);
    }
  } catch {
    return send(res, 404, 'Not Found');
  }
  if (!stat.isFile()) return send(res, 404, 'Not Found');

  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
});

server.on('error', (err) => {
  console.error(`サーバーを起動できません: ${err.message}`);
  process.exit(1);
});

server.listen(port, hostArg, () => {
  console.log(`serving ${root} at http://${hostArg}:${port}/${ignoreCase ? ' (大文字小文字を区別しない)' : ''}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => server.close(() => process.exit(0)));
}
