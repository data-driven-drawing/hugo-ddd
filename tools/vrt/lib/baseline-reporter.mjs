// npm run baseline のとき、スナップショットを「すべて成功したときだけ」snapshots/ に確定させるレポーター。
// 途中で失敗したら、書きかけのものは捨て、前のスナップショットと baseline.json はそのまま残す。
import fs from 'node:fs';
import path from 'node:path';
import { SNAPSHOT_DIR, PENDING_DIR, BASELINE_FILE } from './baseline.mjs';
import { WIDTHS } from './env.mjs';

export default class BaselineReporter {
  onBegin() {
    fs.rmSync(PENDING_DIR, { recursive: true, force: true });
  }

  onEnd(result) {
    const wanted = [...WIDTHS.map((w) => `home-w${w}.png`), 'baseline.json'];
    const present = fs.existsSync(PENDING_DIR) ? fs.readdirSync(PENDING_DIR) : [];
    const complete = wanted.every((f) => present.includes(f));
    if (result.status === 'passed' && complete) {
      for (const f of fs.readdirSync(SNAPSHOT_DIR)) {
        if (/^home-w\d+\.png$/.test(f)) fs.rmSync(path.join(SNAPSHOT_DIR, f));
      }
      fs.rmSync(BASELINE_FILE, { force: true });
      for (const f of wanted) fs.renameSync(path.join(PENDING_DIR, f), path.join(SNAPSHOT_DIR, f));
      console.log(`\nスナップショットを確定しました(${wanted.length - 1} 枚と baseline.json): ${SNAPSHOT_DIR}`);
    } else {
      console.log(`\n基準の作成に失敗したため、スナップショットは書きませんでした(前のスナップショットと baseline.json はそのままです)。`);
    }
    fs.rmSync(PENDING_DIR, { recursive: true, force: true });
  }
}
