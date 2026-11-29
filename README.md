# data driven drawing.

「data driven drawing.」の1ページのサイトです。公開URLは https://data-driven-drawing.org/ です。
2015年に [Hammer](https://hammerformac.com/) で作ったサイトを、見た目を変えずに [Hugo](https://gohugo.io/) で作り直したもので、外部テーマは使いません。

## 必要なもの

- [Hugo](https://gohugo.io/installation/) **v0.170.1**(`netlify.toml` と同じバージョン)
- extended 版は不要です。画像の変換は Hugo の標準機能(WebP・AVIF の書き出しを含む)だけで動き、Sass も使いません。
- npm / Node は、サイト本体のビルドには要りません。見た目の回帰検証(`tools/vrt/`)を動かすときだけ使います。

## 手元での確認とビルド

```sh
hugo server
```

http://localhost:1313/ で確認できます。ファイルを保存すると自動で再読み込みされます。止めるときは `Ctrl+C` です。

```sh
hugo build --gc --minify
```

出力は `public/` に作られます(Git には含めません)。Netlify と同じコマンドです。
最初のビルドは、サムネイルの AVIF を書き出すため約40秒かかります。書き出した画像は `resources/_gen/`(Git には含めません)に残るので、2回目以降は短くなります。
警告をエラーにして確かめたいときは `--panicOnWarning` を足します。

## ディレクトリ構成

```
.
├── hugo.toml                  サイト設定(URL・タイトル・説明文、サムネイルの画像処理の設定 [imaging])
├── netlify.toml               Netlify の設定(ビルドコマンド、Hugo のバージョン、キャッシュ設定)
├── content/
│   └── _index.md              トップページ(タイトルだけ。本文は layouts/home.html にある)
├── data/
│   └── galleries.yaml         ギャラリーの定義(画像の並び順とキャプション)
├── layouts/
│   ├── baseof.html            <html> の骨組み
│   ├── home.html              ページ本文(タイトル、紹介文、ギャラリーの並び、フッター)
│   └── _partials/
│       ├── gallery.html       ギャラリー1つ分のセクション
│       ├── gallery/item.html  1枚分の <figure>(フルサイズ画像へのリンク)
│       ├── gallery/thumb.html サムネイルの <picture>(幅240px。形式の使い分けは後述)
│       ├── head/              <head> の中身(meta.html: メタ情報と favicon、styles.html: CSS)
│       └── lightbox/          ライトボックス用の CSS と JS の読み込み
├── assets/                    Hugo が処理するファイル(出力時にハッシュ付きの名前になるもの、変換されるもの)
│   ├── css/                   素のCSS。main.css が base・layout・top・band・gallery・footer を @import し、
│   │                          css.Build で1本にまとめる。lightbox.css は別で、PhotoSwipe の CSS と結合して読み込む
│   ├── js/lightbox.js         ライトボックスの初期化(PhotoSwipe v5)
│   ├── vendor/photoswipe/5.4.4/   PhotoSwipe v5.4.4(第三者のコード。後述)
│   ├── images/                トップの2つのアイコン画像
│   └── data/                  ギャラリーの画像(フルサイズ)
│       ├── slide/
│       ├── vol1/{work,photo}/
│       ├── vol2/{work,photo}/
│       └── vol5/photo/
├── static/                    そのまま公開されるファイル
│   ├── favicon.ico
│   ├── manifest.webmanifest
│   └── assets/images/         ogp.png と favicon の各サイズ
└── tools/vrt/                 見た目と動作の回帰検証ツール(Playwright。後述)
```

ビルドすると、次のようなファイルが `public/` に出力されます。

| 出力 | 元 |
|---|---|
| `index.html`, `sitemap.xml` | `layouts/` と `content/` |
| `css/main.<ハッシュ>.css` | `assets/css/main.css` と、それが `@import` する `base.css` など |
| `css/lightbox.min.<ハッシュ>.css` | `assets/vendor/photoswipe/5.4.4/photoswipe.css` と `assets/css/lightbox.css`(`layouts/_partials/lightbox/head.html` が結合) |
| `js/lightbox.<ハッシュ>.js` | `assets/js/lightbox.js` と `assets/vendor/photoswipe/`(`layouts/_partials/lightbox/body.html` が1本にまとめる) |
| `data/<ギャラリー>/NN.jpg`, `NN.png`(フルサイズ) | `assets/data/` |
| `data/<ギャラリー>/NN_hu_<ハッシュ>.avif` / `.webp`(サムネイル本体) | 同上から Hugo の画像処理で生成(写真は AVIF、図版は可逆 WebP) |
| `data/<ギャラリー>/NN_hu_<ハッシュ>.jpg` / `.png`(サムネイルの代替) | 同上から生成(AVIF / WebP に対応しないブラウザ向け。写真は JPEG、図版は PNG) |
| `images/`, `favicon.ico`, `manifest.webmanifest`, `assets/images/` | `assets/images/` と `static/` |

## よくある更新

### ギャラリーに画像を足す・並べ替える・キャプションを付ける

ギャラリーの一覧は `data/galleries.yaml` にあり、画像のファイルは `assets/data/` にあります。

1. 画像を `assets/data/` の該当ディレクトリに置きます(例: `assets/data/vol1/work/11.jpg`)。
2. `data/galleries.yaml` の、該当ギャラリーの `items` に1行足します。キャプションは任意です。

   ```yaml
   vol1-work:
     dir: data/vol1/work          # assets/ からの相対パス
     items:
       - file: 01.jpg
       - file: 11.jpg
         caption: 追加した作品の説明
   ```

3. 並べ替えは `items` の行を入れ替えるだけです。画面にもライトボックスにもその順で出ます。

サムネイル(幅240px)と、ライトボックスに必要な画像サイズの情報は、ビルド時に画像から自動で作られます。
サムネイルは `<picture><source …><img …></picture>` で出力され、元画像の種類で形式を分けます。

| 元画像 | `<source>`(サムネイル本体) | `<img>`(AVIF / WebP に対応しないブラウザ向けの代替) |
|---|---|---|
| 写真(JPEG) | AVIF | JPEG |
| 図版(PNG) | 可逆 WebP | PNG |

形式の分け方は `layouts/_partials/gallery/thumb.html`、画質などの設定は `hugo.toml` の `[imaging]` にあります。
`items` に書いたファイルが `assets/` に無いと、ビルドがエラーで止まります。ファイル名は大文字小文字まで一致させてください(Linux では区別されます)。

ギャラリーの表示順は `layouts/home.html` に書いてあります。ギャラリー自体を増やすときは、`galleries.yaml` に追加したうえで、`home.html` に `{{ partial "gallery.html" … }}` の行を足します。

### 本文を直す

上部の開催履歴、紹介文、フッターは `layouts/home.html` に直接書いてあります。ここを編集します。
`<head>` のメタ情報(説明文など)は `hugo.toml` の `title` と `[params] description` と、`layouts/_partials/head/meta.html` です。

見た目は `assets/css/` の各ファイルです(`base.css`・`layout.css`・`top.css`・`band.css`・`gallery.css`・`footer.css`・`lightbox.css`)。

## デプロイ

[Netlify](https://www.netlify.com/) の Git 連携で、`main` への push(プルリクエストのマージ)で自動でビルド・公開されます(確認用: https://hugo-ddd.netlify.app/)。
ビルドの設定は `netlify.toml` にあります。

- `command`: `hugo build --gc --minify`
- `publish`: `public`
- `HUGO_VERSION`: `0.170.1` — Netlify が使う Hugo のバージョンを固定しています。
- `[[headers]]`: ファイル名にハッシュが入る `/css/*` と `/js/*` に、`Cache-Control: public, max-age=31536000, immutable` を付けます。HTML や画像などハッシュの入らないファイルには付けません。

**Hugo のバージョンを上げるとき**は、`netlify.toml` の `HUGO_VERSION` と、この README の「必要なもの」を同じ値に直します。上げたあとは `hugo build --gc --minify --panicOnWarning` が警告なしで通ることと、次の回帰検証(上げる前と上げた後のビルド結果の比較)で見た目が変わっていないことを確かめてください。

## 見た目の回帰検証

`tools/vrt/` は、2つのビルド結果(**基準**と**比較対象**)を [Playwright](https://playwright.dev/) で見比べるツールです。
画面のスクリーンショット、文章・キャプション、要素の位置、ライトボックスの動作、リンク切れ、`<head>` の中身を確かめます。
サイト本体のビルドには関係せず、`tools/vrt/` の外には何も置きません。

### 日常の使い方: 変更前のビルド結果を基準にする

Hugo のバージョンを上げる、CSS やテンプレートを直す、といった更新では、**変更前のビルド結果を基準**に、**変更後のビルド結果を比較対象**にします。
変更前の状態(ここでは `main`)を別のディレクトリへ取り出し、`-d` で出力先を指定してビルドします。

```sh
WORK=$(mktemp -d)

# 変更前(main)をビルド。Hugo のバージョンを上げるときは、ここを古い版の hugo で実行する
git worktree add --detach "$WORK/src" main
(cd "$WORK/src" && hugo build --gc --minify -d "$WORK/before")

# 変更後(いまの作業ツリー)をビルド。Hugo のバージョンを上げるときは、新しい版の hugo で実行する
hugo build --gc --minify -d "$WORK/after"

# 検証(初回だけ npm ci)
cd tools/vrt
npm ci
VRT_BASE_DIR="$WORK/before" npm run baseline                                  # 基準のスナップショットを作る(コミットしない)
VRT_BASE_DIR="$WORK/before" VRT_TARGET_DIR="$WORK/after" npm test             # 比較する
```

使い終わったら `git worktree remove --force "$WORK/src"` と `rm -rf "$WORK"` で片づけます。
Chromium が無い環境では `npx playwright install chromium` を実行します(`/opt/pw-browsers` がある環境では `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` を設定するだけです)。

- 見た目や文章を変えない更新(Hugo のバージョン更新、CSS の整理など)では、`visual`・`content`・`layout`・`lightbox`・`links`・`head` がすべて通ります。
- 基準を変えたときは、必ず `npm run baseline` を作り直します。
- 差が出てよい更新(画像の差し替え、`<head>` の変更、本文の空白だけの変更など)では、環境変数で期待を指定します。たとえば `VRT_EXPECT_FIGURES`(`figure` の数)、`VRT_IGNORE_WHITESPACE`(本文の空白を無視)、`VRT_HEAD_COMPARE` と `VRT_EXPECT_*`(`<head>` の期待値)、`VRT_MAX_DIFF_RATIO`(スクリーンショットの許容差)です。緩めた値は PR の説明に書き残します。指定できる変数の一覧と、過去の PR ごとの指定例は、`tools/vrt/README.md` の「環境変数の一覧」と「各PRの受入テストでの使い方」にあります。

### 旧版(コミット `63f3087`)との比較について

旧版を基準にした検証は、Hugo への移行時に「見た目と動作が変わっていないこと」を確かめるためのものです。
現在の `main` には、旧版から意図して変えた点があります(vol.1 作品ギャラリーの重複画像の削除、本文の `&nbsp;` の除去、サムネイルの作り直し、`<head>` の整理など)。そのため、旧版を基準にすると失敗するテストがあります。日常の検証には使わず、必要なときは上記の環境変数で意図した差を指定します。

準備(`npm ci`)から失敗時の見方、環境変数の一覧、旧版の取り出し方(`scripts/extract-baseline.sh`)まで、詳しい手順は [`tools/vrt/README.md`](tools/vrt/README.md) にあります。

## 履歴

このレポジトリの最初の2つのコミットは、Hugo に移す前の姿です。作業ツリーにはもうありませんが、Git の履歴から見られます。

| コミット | 内容 |
|---|---|
| `63f3087` | 2015年に Hammer で作った、公開中の配信物そのもの(旧版) |
| `d5efbdb` | Hammer のソース(`_source-hammer/`。SCSS と includes) |

```sh
git show 63f3087:index.html                      # 旧版の index.html を表示
git show d5efbdb:_source-hammer/index.html       # Hammer のソースの index.html を表示
git ls-tree -r --name-only d5efbdb _source-hammer   # Hammer のソースの一覧

# ディレクトリごと取り出す(作業ツリーは変わらない)
mkdir /tmp/ddd-old && git archive 63f3087 | tar -x -C /tmp/ddd-old
mkdir /tmp/ddd-hammer && git archive d5efbdb _source-hammer | tar -x -C /tmp/ddd-hammer
```

`tools/vrt/` は、旧版を基準として取り出す手順を `tools/vrt/scripts/extract-baseline.sh` にまとめています。

## 第三者のコードとライセンス

- [PhotoSwipe](https://photoswipe.com/) v5.4.4(MIT License、Copyright (c) 2014-2022 Dmitry Semenov)
  - 同梱場所: `assets/vendor/photoswipe/5.4.4/`(`photoswipe.esm.js`、`photoswipe-lightbox.esm.js`、`photoswipe.css`)
  - ライセンス全文: `assets/vendor/photoswipe/5.4.4/LICENSE`
  - npm は使わず、配布物をそのままコピーしてあります。更新するときは、新しい版のディレクトリ(例: `5.x.y/`)を作り、`assets/js/lightbox.js` と `layouts/_partials/lightbox/head.html` の参照先を変えます。
- Google Fonts の Dancing Script(Bold)を、`layouts/_partials/head/styles.html` から外部読み込みしています。
