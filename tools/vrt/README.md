# VRT: 見た目と動作の回帰検証ツール

https://data-driven-drawing.org/ を Hugo で作り直す過程で、「見た目と動作が変わっていないこと」を確かめるためのツールです。
**基準**(2015年に Hammer で作った公開中のサイト。コミット `63f3087`)と **比較対象**(`hugo build --gc --minify` の出力 `public/` など)を [Playwright](https://playwright.dev/) で見比べます。

画像のWebP化、PhotoSwipe v4→v5 の更新、CSSの書き直し、head の整理といった後続のPRでも、それぞれの受入テストとして同じ手順で使えます。

- Node 22 / Chromium / `@playwright/test` 1.63.0(`package-lock.json` で固定)
- このディレクトリの外(レポジトリのルート)には何も置きません

## 使い方(初めての人向け)

すべて `tools/vrt/` の中で実行します。

### 1. 準備

```sh
cd tools/vrt
npm ci
```

Chromium は、すでに入っているものを使います。`/opt/pw-browsers` に入っている環境では `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` を設定するだけです。
ブラウザがない環境では `npx playwright install chromium` を実行してください。
実行ファイルを直接指定したいときは `VRT_CHROMIUM_PATH=/path/to/chrome` を使います。

### 2. 基準を取り出す

```sh
BASE=$(scripts/extract-baseline.sh)      # 既定は 63f3087。別のコミットは引数で指定
echo "$BASE"                             # /tmp/ddd-baseline.XXXXXX
```

### 3. 基準のスナップショットを作る(最初に1回。コミットしない)

```sh
VRT_BASE_DIR="$BASE" npm run baseline
```

`snapshots/` に8枚(幅ごと)の全画面スクリーンショットができます。`.gitignore` で除外してあり、コミットしません。
基準が変わらない限り、作り直す必要はありません。

### 4. 比較対象を検証する

Hugo のビルド出力(例: レポジトリ直下の `public/`)を比較対象にします。

```sh
VRT_BASE_DIR="$BASE" VRT_TARGET_DIR=../../public npm test
```

`VRT_BASE_DIR` / `VRT_TARGET_DIR` を指定すると、`scripts/serve.mjs` でそれぞれ静的配信します(基準は 4170、比較対象は 4171)。
すでに起動しているサーバー(`hugo server` など)を使うときは、代わりに URL を渡します。

```sh
VRT_BASE_DIR="$BASE" VRT_TARGET_URL=http://localhost:1313/ npm test
```

どれか1種類だけ実行したいときは `npm run test:visual` / `test:content` / `test:layout` / `test:lightbox` / `test:links` を使います。
`visual`・`lightbox`・`links` は比較対象だけを使うので、`VRT_BASE_*` は要りません(`visual` は手順3のスナップショットが必要)。

### 5. 失敗したら

- 全画面スクリーンショットの差分画像: `test-results/<テスト名>/home-w<幅>-{expected,actual,diff}.png`
- layout の差分一覧(全件): `test-results/<テスト名>/layout-diff.json`。失敗メッセージには先頭40件が出ます
- HTML レポート: `npx playwright show-report`

### 道具そのものの確認(基準を基準と比べる)

道具が正しく動くかは、基準を2つのポートで配信して比べると確かめられます。5種類すべてが通るはずです。

```sh
VRT_BASE_DIR="$BASE" VRT_TARGET_DIR="$BASE" VRT_TARGET_IGNORE_CASE=1 \
VRT_EXPECT_FIGURES="5,11,4,23,11,23" npm test
```

`VRT_TARGET_IGNORE_CASE=1` が必要な理由は次の「大文字小文字」を参照してください。

## 大文字小文字について(重要)

基準のコミットには、HTML が `data/vol5/photo/01.jpg` と参照しているのに、ファイル名は `01.JPG`(大文字)になっているものが23枚あります(`data/vol5/photo/` のフルサイズ画像。サムネイルは小文字で問題なし)。
公開中のサイトは大文字小文字を区別しないサーバーで配信されているので問題になっていませんが、大文字小文字を区別するサーバー(Linux 上の Hugo、GitHub Pages など)では **404 になり、ライトボックスで大きい画像が開きません**。

そこで `serve.mjs` に `--ignore-case` を付けられるようにしてあります。

| | 既定 | 理由 |
|---|---|---|
| 基準(`VRT_BASE_DIR`) | 区別しない | 公開中のサイトの挙動を再現するため |
| 比較対象(`VRT_TARGET_DIR`) | **区別する** | 移行後のサイトが本番で 404 にならないかを、そのまま検出するため |

比較対象を基準そのものにして道具を確かめるとき(上の例)だけ、`VRT_TARGET_IGNORE_CASE=1` を付けます。
Hugo への移行では、ファイル名(または参照側)を揃える必要があります。揃っていなければ `links` と `lightbox` が失敗します。

## 各テストの判定内容

共通の準備(`lib/page.mjs`):

- `connect.facebook.net` へのリクエストを遮断する(Google Fonts の Dancing Script は読み込む)
- `document.fonts.ready` を待つ
- 最下部までスクロールして遅延読み込みを済ませ、すべての `img` の読み込み完了を待ってから先頭へ戻る
- アニメーションを無効にする(CSS の `animation`/`transition` を無効化し、`prefers-reduced-motion: reduce` も有効にする)
- ビューポートは幅 360・480・481・767・768・1029・1030・1440、高さ 900
- **ギャラリー** は「`figure` の親要素」を文書順にまとめたものとして識別する(ID の重複や `data-gallery` 属性には頼らない)

| テスト | 対象 | 判定内容 |
|---|---|---|
| `visual` | 比較対象 | 8つの幅で全画面スクリーンショットを撮り、基準のスナップショットと比べる。差のあるピクセルの割合が `VRT_MAX_DIFF_RATIO` 以下なら合格。画像サイズ(= ページの高さ)が違えば失敗 |
| `content` | 基準と比較対象 | (1) `document.body.innerText` が一致(幅360と1440)。(2) ギャラリーごとの `figure` の数が一致。(3) `figure` ごとの `figcaption` の文字列(なければ空)が一致。(4) `VRT_EXPECT_FIGURES` を指定したときは、比較対象のギャラリーごとの `figure` の数がその値と一致 |
| `layout` | 基準と比較対象 | 8つの幅それぞれで、`h1`・`li`・`p`・`figure`・`figure img`・`figcaption` の bounding box(x, y, 幅, 高さ。文書順)を比べ、差が `VRT_BBOX_TOLERANCE`(px)を超えた要素を、セレクタ・順番・基準値・実測値の一覧で出す。個数が違うときも報告する |
| `lightbox` | 比較対象 | 各ギャラリーで、先頭のサムネイルをクリックすると `.pswp.pswp--open` が表示され、表示中の `.pswp__img` に先頭のフルサイズ画像の URL が含まれる。→ キーで2枚目のフルサイズ画像が表示される。先頭の `figcaption` があるギャラリーでは、そのキャプション(2枚目にあれば2枚目のも)が `.pswp` の中に表示される。Esc で閉じる。この間に `console.error` と `pageerror` が0件(下記の除外を除く)。PhotoSwipe v4・v5 のどちらでも動くよう、共通のクラス名(`.pswp`・`.pswp--open`・`.pswp__img`)だけに頼る |
| `links` | 比較対象 | (1) ページの読み込み中(スクロールによる遅延読み込みを含む)に、同一オリジンのリクエストが 4xx・5xx や通信失敗になっていない。(2) `a[href]`・`img[src]`・`link[href]`・`script[src]`(と `img` の実際の `currentSrc`)のうち同一オリジンのものが、すべて 200 を返す。(3) `link[rel=manifest]` の manifest を読み、`icons` のうち同一オリジンのものがすべて 200 を返す。外部ドメインへのリンクは検査しない |

### console error の除外

`lightbox` では、次のものを除いて `console.error` / `pageerror` が0件であることを確かめます。

- 遮断したホスト(`connect.facebook.net` と `VRT_EXTRA_BLOCK_HOSTS`)に由来するもの
- Hammer の自動リロード用 WebSocket(`ws://…:35353`)の接続失敗。基準の `index.html` に残っている古い仕掛けで、1秒ごとに再接続を試みてエラーになります
- `VRT_IGNORE_CONSOLE` の正規表現に一致するもの

## 環境変数の一覧

| 変数 | 既定 | 意味 |
|---|---|---|
| `VRT_BASE_URL` | なし | 基準の URL(起動済みのサーバー) |
| `VRT_BASE_DIR` | なし | 基準のディレクトリ。`serve.mjs` で配信する(`VRT_BASE_URL` とは同時に指定できない) |
| `VRT_BASE_PORT` | `4170` | `VRT_BASE_DIR` の配信ポート |
| `VRT_BASE_IGNORE_CASE` | `1` | 基準の配信でファイル名の大文字小文字を区別しない |
| `VRT_TARGET_URL` | なし | 比較対象の URL |
| `VRT_TARGET_DIR` | なし | 比較対象のディレクトリ(例: `../../public`) |
| `VRT_TARGET_PORT` | `4171` | `VRT_TARGET_DIR` の配信ポート |
| `VRT_TARGET_IGNORE_CASE` | `0` | 比較対象の配信で大文字小文字を区別しない(上記「大文字小文字について」を参照) |
| `VRT_MAX_DIFF_RATIO` | `0.001` | `visual` で許容する、差のあるピクセルの割合(0〜1) |
| `VRT_PIXEL_THRESHOLD` | `0.1` | `visual` で、1ピクセルを「違う」と見なす色の差(0〜1。小さいほど厳しい) |
| `VRT_BBOX_TOLERANCE` | `0` | `layout` で許容する bounding box の差(px) |
| `VRT_EXPECT_FIGURES` | なし | 例 `5,11,4,23,11,23`。指定すると `content` が比較対象のギャラリーごとの `figure` の数をこの値と照合する |
| `VRT_EXTRA_BLOCK_HOSTS` | なし | 追加で遮断するホスト(カンマ区切り)。オフライン環境で Google Fonts を遮断したいときは `fonts.googleapis.com,fonts.gstatic.com` |
| `VRT_IGNORE_CONSOLE` | なし | `lightbox` で無視する console error の正規表現 |
| `VRT_CHROMIUM_PATH` | なし | Chromium の実行ファイル。未指定なら Playwright の既定(`PLAYWRIGHT_BROWSERS_PATH`)を使う |
| `VRT_MODE` | なし | `baseline` で、基準からスナップショットを作る。`npm run baseline` が設定する |

## 補足

- `visual` は、スナップショットがないと**失敗**します(実測値を新しい基準として書き込むことはしません)。先に `npm run baseline` を実行してください。
- 画像のWebP化のように、ピクセルが少しだけ変わるのが想定内のPRでは、`VRT_MAX_DIFF_RATIO` や `VRT_PIXEL_THRESHOLD` を上げて実行します。値を緩めたことは、PRの説明に書き残してください。
- スナップショットは Chromium・OS・フォントに依存します。基準の作成と比較は同じ環境で行ってください(Google Fonts の取得状況が変わると差が出ます)。
- 構成: `scripts/serve.mjs`(静的サーバー)、`scripts/extract-baseline.sh`(基準の取り出し)、`lib/`(環境変数の解決とページ操作の共通処理)、`tests/*.spec.mjs`。
