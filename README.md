# data driven drawing.

「data driven drawing.」の1ページのサイトです。公開URLは https://data-driven-drawing.org/ です。
2015年に [Hammer](https://hammerformac.com/) で作ったサイトを、見た目を変えずに [Hugo](https://gohugo.io/) で作り直したもので、外部テーマは使いません。

## 必要なもの

- [Hugo](https://gohugo.io/installation/) **v0.170.1**(`netlify.toml` と同じバージョン)
- extended 版は不要です。画像の変換は Hugo の標準機能(WebP の書き出しを含む)だけで動き、Sass も使いません。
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
警告をエラーにして確かめたいときは `--panicOnWarning` を足します。

## ディレクトリ構成

```
.
├── hugo.toml                  サイト設定(URL・タイトル・説明文、画像処理の設定)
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
│       ├── gallery/thumb.html サムネイルの <img>(幅240pxのWebPを生成)
│       ├── head/              <head> の中身(meta.html: メタ情報と favicon、styles.html: CSS)
│       └── lightbox/          ライトボックス用の CSS と JS の読み込み
├── assets/                    Hugo が処理するファイル(出力時にハッシュ付きの名前になるもの、変換されるもの)
│   ├── css/                   素のCSS。main.css が他を @import し、css.Build で1本にまとめる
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
| `css/main.<ハッシュ>.css`, `css/lightbox.min.<ハッシュ>.css` | `assets/css/` と PhotoSwipe の CSS |
| `js/lightbox.<ハッシュ>.js` | `assets/js/lightbox.js` と `assets/vendor/photoswipe/` |
| `data/<ギャラリー>/NN.jpg`(フルサイズ) | `assets/data/` |
| `data/<ギャラリー>/NN_hu_<ハッシュ>.webp`(サムネイル) | 同上から Hugo の画像処理で生成 |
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

サムネイル(幅240pxのWebP)と、ライトボックスに必要な画像サイズの情報は、ビルド時に画像から自動で作られます。
`items` に書いたファイルが `assets/` に無いと、ビルドがエラーで止まります。ファイル名は大文字小文字まで一致させてください(Linux では区別されます)。

ギャラリーの表示順は `layouts/home.html` に書いてあります。ギャラリー自体を増やすときは、`galleries.yaml` に追加したうえで、`home.html` に `{{ partial "gallery.html" … }}` の行を足します。

### 本文を直す

上部の開催履歴、紹介文、フッターは `layouts/home.html` に直接書いてあります。ここを編集します。
`<head>` のメタ情報(説明文など)は `hugo.toml` の `title` と `[params] description` と、`layouts/_partials/head/meta.html` です。

見た目は `assets/css/` の各ファイルです(`base.css`・`layout.css`・`top.css`・`band.css`・`gallery.css`・`footer.css`・`lightbox.css`)。

## デプロイ

[Netlify](https://www.netlify.com/) の Git 連携で、ブランチを push すると自動でビルドされて公開されます(確認用: https://hugo-ddd.netlify.app/)。
ビルドの設定は `netlify.toml` にあります。

- `command`: `hugo build --gc --minify`
- `publish`: `public`
- `HUGO_VERSION`: `0.170.1` — Netlify が使う Hugo のバージョンを固定しています。
- `[[headers]]`: ファイル名にハッシュが入る `/css/*` と `/js/*` に、`Cache-Control: public, max-age=31536000, immutable` を付けます。HTML や画像などハッシュの入らないファイルには付けません。

**Hugo のバージョンを上げるとき**は、`netlify.toml` の `HUGO_VERSION` と、この README の「必要なもの」を同じ値に直します。上げたあとは `hugo build --gc --minify --panicOnWarning` と、次の回帰検証で確かめてください。

## 見た目の回帰検証

`tools/vrt/` は、公開中の旧版(コミット `63f3087`)と、いまのビルド結果を [Playwright](https://playwright.dev/) で見比べるツールです。
画面のスクリーンショット、文章・キャプション、要素の位置、ライトボックスの動作、リンク切れを確かめます。
サイト本体のビルドには関係せず、`tools/vrt/` の外には何も置きません。
準備(`npm ci`)から実行・失敗時の見方、環境変数の一覧まで、詳しい手順は [`tools/vrt/README.md`](tools/vrt/README.md) にあります。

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
