# VRT: 見た目と動作の回帰検証ツール

https://data-driven-drawing.org/ を Hugo で作り直す過程で、「見た目と動作が変わっていないこと」を確かめるためのツールです。
**基準**(2015年に Hammer で作った公開中のサイト。コミット `63f3087`)と **比較対象**(`hugo build --gc --minify` の出力 `public/` など)を [Playwright](https://playwright.dev/) で見比べます。

画像のWebP化、PhotoSwipe v4→v5 の更新、CSSの書き直し、head の整理といった後続のPRでも、それぞれの受入テストとして同じ手順で使えます([各PRの受入テストでの使い方](#各prの受入テストでの使い方))。

- Node 22 以上(`package.json` の `engines` に `>=22` と書いてあります。動作を確かめたのは 22.x) / Chromium / `@playwright/test` 1.63.0(`package-lock.json` で固定)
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

`extract-baseline.sh` は `mktemp -d` で一時ディレクトリを作り、**自動では消しません**。使い終わったら自分で消してください。

```sh
rm -rf "$BASE"
```

出力先を引数で指定する場合(`scripts/extract-baseline.sh 63f3087 <出力先>`)は、存在しないか空のディレクトリにします。

### 3. 基準のスナップショットを作る(最初に1回。コミットしない)

```sh
VRT_BASE_DIR="$BASE" npm run baseline
```

`snapshots/` に8枚(幅ごと)の全画面スクリーンショットと、どの基準から作ったかの記録 `snapshots/baseline.json`(接続先の URL またはディレクトリと、基準の `index.html` の SHA-256)ができます。`.gitignore` で除外してあり、コミットしません。
スナップショットは、基準の画像が読み込めていないなど、ページが壊れていないことを確かめてから撮ります(同一オリジンのリクエストの失敗や、`naturalWidth` が 0 の画像があれば、スナップショットを撮らずに失敗します)。いったん `snapshots/.pending` に書き、8枚と `baseline.json` がすべてそろって成功したときだけ `snapshots/` に移します。途中で失敗したときは、前のスナップショットと `baseline.json` がそのまま残ります。
基準が変わらない限り、作り直す必要はありません。**基準を変えたとき(旧版 → 別の PR のビルド結果など)は、必ず作り直します**。作り直さずに `npm test` を実行すると、記録と今の基準の `index.html` のハッシュが食い違い、`visual: スナップショットが、指定された基準から作られたものである` が失敗します(`VRT_BASE_*` を指定したときだけ照合します。基準を指定しない `visual` だけの実行では照合しません)。
ハッシュが同じなら、基準を取り出し直した別のディレクトリでも通ります(接続先の違いは注記に出るだけです)。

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

どれか1種類だけ実行したいときは `npm run test:visual` / `test:content` / `test:layout` / `test:lightbox` / `test:links` / `test:head` を使います。
`visual`・`lightbox`・`links` と `head` の一部(期待値の検査と URL の検査)は比較対象だけを使うので、`VRT_BASE_*` は要りません(`visual` は手順3のスナップショットが必要)。

### 5. 失敗したら

- 全画面スクリーンショットの差分画像: `test-results/<テスト名>/home-w<幅>-{expected,actual,diff}.png`
- layout の差分一覧(全件): `test-results/<テスト名>/layout-diff.json`。失敗メッセージには先頭40件が出ます
- HTML レポート: `npx playwright show-report`

### 道具そのものの確認(基準を基準と比べる)

道具が正しく動くかは、基準を2つのポートで配信して比べると確かめられます。5種類(visual・content・layout・lightbox・links)と head のすべてが通るはずです。

```sh
VRT_BASE_DIR="$BASE" VRT_TARGET_DIR="$BASE" VRT_TARGET_IGNORE_CASE=1 \
VRT_EXPECT_FIGURES="5,11,4,23,11,23" VRT_ASPECT_TOLERANCE=off npm test
```

- `VRT_TARGET_IGNORE_CASE=1` が必要な理由は次の「大文字小文字」を参照してください。
- **`VRT_ASPECT_TOLERANCE=off`(縦横比の検査をしない)が必要な理由**: 旧版は、ライトボックスに渡す寸法(`data-size`)が画像の実寸と食い違っています。77件中34件が実寸と違い、うち25件は縦横比が2%を超えて違います(例: `data/vol1/work/08.jpg` は実寸 680x960 の縦長なのに 960x680、`data/vol1/photo/` の23枚は実寸 960x640 なのに 960x680、`data/vol2/work/01.jpg` は実寸 640x424 なのに別の値)。そのため旧版のライトボックスでは画像が歪んで表示され、縦横比の検査は旧版に対して**正しく失敗します**。旧版を比較対象にしたとき、この検査は通らないのが正しい挙動であり、道具の確認では外します。
  旧版に対して `VRT_LIGHTBOX_SAMPLES=all` で縦横比の検査をすると、失敗するのは上の25件とちょうど一致します(画像ファイルの実寸から別に計算した25件と照合済み)。残りの9件は食い違いが 0.6% 以下で、許容(既定 2%)の内側です。

## 大文字小文字について(重要)

基準のコミットには、HTML が `data/vol5/photo/01.jpg` と参照しているのに、ファイル名は `01.JPG`(大文字)になっているものが23枚あります(`data/vol5/photo/` のフルサイズ画像。サムネイルは小文字で問題なし)。
**公開中のサイトは大文字小文字を区別しません**。`https://data-driven-drawing.org/data/vol5/photo/01.jpg` と `01.JPG` のどちらも、同じ画像(156,919 バイト)を HTTP 200 で返すことを `curl` で確認しています。
一方、大文字小文字を区別するサーバー(Linux 上の Hugo、GitHub Pages など)では **404 になり、ライトボックスで大きい画像が開きません**。

そこで `serve.mjs` に `--ignore-case` を付けられるようにしてあります。

| | 既定 | 理由 |
|---|---|---|
| 基準(`VRT_BASE_DIR`) | 区別しない | 公開中のサイトの挙動を再現するため |
| 比較対象(`VRT_TARGET_DIR`) | **区別する** | 移行後のサイトが本番で 404 にならないかを、そのまま検出するため |

比較対象を基準そのものにして道具を確かめるとき(上の例)だけ、`VRT_TARGET_IGNORE_CASE=1` を付けます。
Hugo への移行では、ファイル名(または参照側)を揃える必要があります。揃っていなければ `links` と `lightbox` が失敗します。

## 旧版の既知の状態

- 幅360では見出しがはみ出し、ページの横幅が376pxになります(全画面スクリーンショットは 376px 幅)。これは旧版の既知の状態で、見た目を変えない移行では、そのまま再現するのが正しい結果です。幅360の `visual` と `layout` は、この状態を基準にして比べます。
- ライトボックスに渡す寸法(`data-size`)の食い違い(上記)。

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
| `visual` | 比較対象 | 8つの幅で全画面スクリーンショットを撮り、基準のスナップショットと比べる。差のあるピクセルの割合が `VRT_MAX_DIFF_RATIO` 以下なら合格。画像サイズ(= ページの高さ)が違えば失敗(`VRT_HEIGHT_TOLERANCE` px 以内なら、幅が同じときに限り、上端から短い方の高さまでの共通の領域で画素を比べる。既定 0)。撮る前後に、同一オリジンのリクエストの失敗や読み込めていない画像(`naturalWidth` が 0)がないことも確かめる。基準(`VRT_BASE_*`)が指定されているときは、スナップショットを作ったときの基準(`snapshots/baseline.json`)と今の基準の `index.html` のハッシュが同じであることも確かめる |
| `content` | 基準と比較対象 | (1) `document.body.innerText` が一致(幅360と1440。`VRT_IGNORE_WHITESPACE=1` なら空白をすべて取り除いて比べる)。(2) ギャラリーごとの `figure` の数が一致。(3) `figure` ごとの `figcaption` の文字列(なければ空)が一致。(4) `figure` ごとの「リンク先のパス」と「サムネイルの識別名」が一致(サムネイルは `img` の `src`・`currentSrc` と、`<picture>` のすべての `<source>` の `srcset` の全候補が、基準と同じ識別名になること)。(5) `figure` の外にある `img`(タイトル横のアイコンなど)の識別名が一致。`VRT_EXPECT_FIGURES` を指定したときの扱いは下記 |
| `layout` | 基準と比較対象 | 8つの幅それぞれで、`h1`・`li`・`p`・`figure`・`figure img`・`figcaption` の bounding box(x, y, 幅, 高さ。文書順)を比べ、差が `VRT_BBOX_TOLERANCE`(px)を超えた要素を、セレクタ・順番・基準値・実測値の一覧で出す。個数が違うときも報告する |
| `lightbox` | 比較対象 | 各ギャラリーで、確認する figure(先頭から `VRT_LIGHTBOX_SAMPLES` 枚。既定 4 枚。加えて最後の1枚と、縦長の画像の最初の1枚は必ず)について、サムネイルのクリック(続く枚数は → キー)でライトボックス(`.pswp.pswp--open`)が開き、表示中の `.pswp__img` に、その図のリンク先の URL が含まれ、キャプションがあれば表示され、**表示上の縦横比がその画像の実寸(`naturalWidth` / `naturalHeight`)の縦横比と `VRT_ASPECT_TOLERANCE`(既定 2%)以内で合う**。Esc で閉じる。この間に `console.error` と `pageerror` が0件(下記の除外を除く)。PhotoSwipe v4・v5 のどちらでも動くよう、共通のクラス名(`.pswp`・`.pswp--open`・`.pswp__img`)だけに頼る。縦横比の食い違いは、残りの確認を続けたうえで全件を一覧にして失敗にする。開くアニメーションの途中の値を拾わないよう、表示サイズが2回続けて同じになったときの値で判定する |
| `links` | 比較対象 | (1) ページの読み込み中(スクロールによる遅延読み込みを含む)に、同一オリジンのリクエストが 4xx・5xx や通信失敗になっていない。(2) `a[href]`・`img[src]`・`img` と `<source>` の `srcset` の全候補(ブラウザが選ばなかった形式や `2x` の候補も含む)・`link[href]`・`script[src]`(と `img` の実際の `currentSrc`)のうち同一オリジンのものが、すべて 200 を返す。(3) `link[rel=manifest]` の manifest を読み、`icons` のうち同一オリジンのものがすべて 200 を返す(`VRT_EXPECT_MANIFEST=absent` ならこの検査は行わない)。外部ドメインへのリンクは検査しない |
| `head` | 基準と比較対象(一部は比較対象のみ) | (1) 既定では、基準と比較対象の head の要約を突き合わせ、差を一覧で出す。(2) 期待値(下記の環境変数)を指定したときは、それを満たす。(3) head から参照される同一オリジンの URL が、常にすべて 200 を返す。詳細は下記 |

### 画像の対応(content の (4)(5))

- **リンク先**: `figure` 内の `a` の `href` を絶対 URL にしたパス(オリジンを除く)。相対(`data/…`)でもルートからの絶対(`/data/…`)でも、同じパスなら差ではありません。
- **サムネイルの識別名**: 「ギャラリーのディレクトリ(`thumb/` は除く)+ ファイル名(拡張子と Hugo の `_hu_<ハッシュ>` を除く)」。`data/vol1/photo/thumb/03.jpg` も `data/vol1/photo/03_hu_abc.avif` も `data/vol1/photo/03` になります。別のギャラリーの同じ番号の画像に差し替えると、識別名が変わって検出されます。
- **`<picture>` の扱い**: 1つの図につき、`img` の `src` と `currentSrc`、`img` と `<source>` の `srcset` の全候補から識別名を作り、そのすべてが基準の識別名と一致する必要があります。2枚の `<source>` の `srcset` を入れ替えると検出されます。
- **`figure` の外の `img`** は、ファイル名だけの識別名(拡張子と `_hu_<ハッシュ>` を除く。ディレクトリは含めない)で、文書順の並びを比べます。Hugo への移行でアイコンのディレクトリが変わるためです。
- 2枚のリンク先を入れ替える、1枚のリンク先を隣の画像にする、タイトル横のアイコンを別の画像に差し替える、といった改変を検出します。

#### `VRT_EXPECT_FIGURES` を指定したとき(figure の数を意図して変える PR)

- ギャラリーごとの `figure` の数の「基準との比較」を、比較対象の数と `VRT_EXPECT_FIGURES` の照合に置き換えます。
- `figcaption`・リンク先とサムネイルの識別名は、「比較対象の並びが、基準の並びから一部を除いたものになっている」ことで判定します(順序を保った部分列)。取り除いた分だけ並びが短くなるのは許し、並べ替えや、基準にない図は検出します。

### head の検査

要約するもの: `html` の `lang`、`title`、`meta` の `name` / `property`(と `http-equiv`)と `content`、`link` の `rel` と `href`。次は差として扱いません。

- fingerprint 付きのファイル名(`style.<ハッシュ>.css` → `style.css`)と、Hugo の画像処理の `_hu_<ハッシュ>`
- パスの表記(相対 `assets/…` とルートからの絶対 `/assets/…`)
- Hugo の `<meta name="generator">`
- `viewport` の `content` の書き方の違い(`initial-scale=1.0` と `initial-scale=1`)
- `rel=stylesheet`・`preload` などリソース読み込み用の `link`(読み込めることは `links` が、見た目は `visual` が確かめます)

差は「基準にあって比較対象にない」「比較対象にだけある」の一覧で出ます。本番ドメインの絶対 URL(`og:url`・`og:image` など)は、突き合わせでは書かれたままの文字列で比べます(`http://` から `https://` に変えれば差になります)。

head から参照される同一オリジンの URL(すべての `link` の `href`、URL に見える `meta` の `content`(`og:image`・`msapplication-TileImage`・`msapplication-config` など)、manifest の中のアイコン・スクリーンショット、`browserconfig.xml` の中の `src`)は、常に 200 を返すことを確かめます。**本番ドメインの絶対 URL(`VRT_PRODUCTION_HOSTS`、既定 `data-driven-drawing.org` と `www.data-driven-drawing.org`)は、比較対象のオリジンに読み替えて**検査します(例: `https://data-driven-drawing.org/assets/images/ogp.png` → `http://127.0.0.1:4171/assets/images/ogp.png`)。

head を意図して変える PR は、`VRT_HEAD_COMPARE=0` で突き合わせを無効にし、期待値を指定します。

| 変数 | 意味 |
|---|---|
| `VRT_EXPECT_LANG` | `<html lang>` の期待値(例 `en`) |
| `VRT_EXPECT_TITLE` | `<title>` の期待値(例 `data driven drawing.`) |
| `VRT_EXPECT_HEAD_PRESENT` | head にあるべき要素の CSS セレクタ(`;` 区切り。例 `meta[property="og:image"];link[rel=canonical]`) |
| `VRT_EXPECT_HEAD_ABSENT` | head にあってはならない要素の CSS セレクタ(`;` 区切り) |
| `VRT_EXPECT_MANIFEST` | `present`(manifest がある)、`absent`(ない)、または manifest のパス(例 `manifest.webmanifest`)。突き合わせが有効なときは、manifest の `link` の差をこの期待値での判定に置き換える |

### console error の除外

`lightbox` では、次のものを除いて `console.error` / `pageerror` が0件であることを確かめます。

- 遮断したホスト(`connect.facebook.net` と `VRT_EXTRA_BLOCK_HOSTS`)に由来するもの
- Hammer の自動リロード用 WebSocket(`ws://…:35353`)の接続失敗。基準の `index.html` に残っている古い仕掛けで、1秒ごとに再接続を試みてエラーになります
- `VRT_IGNORE_CONSOLE` の正規表現に一致するもの

## 各PRの受入テストでの使い方

PR の呼び名は GitHub の PR 番号です。`BASE` は手順2の旧版、`PR#n` は各ブランチを `git worktree add` で取り出し、`hugo build --gc --minify -d <出力先>` でビルドした出力先です。

| PR | ブランチ | 内容 |
|---|---|---|
| #1 | `claude/determined-knuth-ucr137` | Hugo への移行 |
| #2 | `claude/pr2-image-pipeline` | 画像パイプライン(サムネイルを `<picture>` で出す) |
| #3 | `claude/pr8-dedupe-vol1-work` | 2番目のギャラリーの重複した figure を削除 |
| #4 | `claude/pr7-vrt` | この道具(サイトの出力は変わらない) |
| #5 | `claude/pr4-modern-css` | CSS の書き直し |
| #6 | `claude/pr3-photoswipe-v5` | PhotoSwipe v4 → v5 |
| #7 | `claude/pr5-head-cleanup` | head の整理 |
| #8 | `claude/pr6-readme-netlify` | README と Netlify の設定(サイトの出力は変わらない) |

### 基準の選び方

- **#1 だけが、旧版(`BASE`)を基準にします。**
- **それ以外は、そのPRより前にマージ済みのPRをすべて含んだビルド結果を基準にします。** 各PRが意図して変えるのは自分の差だけなので、基準に直前までの状態を使うと、ほかのPRの差と混ざりません。
  PR を番号順(#1 → #2 → #3 → #5 → #6 → #7 → #8)にマージして積み重ねるなら、#n の基準は「#n の直前までをマージした状態」のビルド結果です。まだマージしていない PR が基準に入っているときは、基準を #1 のビルド結果にして、下の表の指定をそのまま使います(単独で確認する場合)。
- 基準を変えたら、手順3の `npm run baseline` を作り直します。

### 各PRの指定

| PR | 指定する環境変数 | 通るべきテスト | 差が出てよいテストと理由 |
|---|---|---|---|
| #1 | なし | すべて(visual・content・layout・lightbox・links・head) | なし。ライトボックスに渡す寸法が実寸になるので、縦横比の検査は(旧版と違って)通る |
| #2 | `VRT_BBOX_TOLERANCE=0.2`、`VRT_HEIGHT_TOLERANCE=1`、`VRT_MAX_DIFF_RATIO=0.02` | すべて(content・lightbox・links・head・layout・visual)。サムネイルの識別名は、ハッシュ付きの `<picture>` の `<source>`(AVIF・WebP)と `img`(JPEG・PNG)のすべてが基準と一致する | 指定なしだと layout(`img` の `width`/`height` 属性で最大 0.14px の端数が出る)と visual(サムネイルの再エンコードと、縦横比が実寸どおりになったことでの高さ 1px の差、幅によって差のある画素 1.5% 以内)が差になる。`VRT_BBOX_TOLERANCE` 以下、`VRT_HEIGHT_TOLERANCE` 以下、`VRT_MAX_DIFF_RATIO` 以下に収めている。緩めた値を PR に書く |
| #3 | `VRT_EXPECT_FIGURES="5,10,4,23,11,23"` | content・lightbox・links・head | layout と visual(figure が1枚減り、下の要素がずれる) |
| #5 | `VRT_IGNORE_WHITESPACE=1`、`VRT_BBOX_TOLERANCE=0.5` | すべて(content は空白を除く、layout は 0.5px) | CSS の書き直しの内容次第で visual に差が出うる。出たら緩めた値を PR に書く |
| #6 | なし | すべて | なし |
| #7 | `VRT_HEAD_COMPARE=0`、`VRT_EXPECT_LANG=en`、`VRT_EXPECT_TITLE='data driven drawing.'`、`VRT_EXPECT_MANIFEST=manifest.webmanifest` | head(期待値と URL の検査)・links・content・layout・lightbox・visual(#5 をマージしたあとの状態を基準にしたとき) | head の突き合わせ(意図して変えるので無効にする)。**#5 をマージする前の状態(基準が #1 のビルド結果)では、visual の幅360だけが差になる**。原因は、旧CSSの `p { hyphens: auto }` が `lang="en"` になると効き始めること。#5(CSS の書き直し)でこの指定を外して解消済み |
| #8 | なし | すべて | なし(サイトの出力は #7 までをマージした状態と同一) |
| 最終状態(全PRをマージした `main`) | 基準は旧版 `BASE`。`VRT_EXPECT_FIGURES="5,10,4,23,11,23"`、`VRT_IGNORE_WHITESPACE=1`、`VRT_HEAD_COMPARE=0`、`VRT_EXPECT_LANG=en`、`VRT_EXPECT_TITLE='data driven drawing.'`、`VRT_EXPECT_MANIFEST=manifest.webmanifest` | content・lightbox・links・head | layout と visual(figure が1枚減り、サムネイルが変わり、CSS も書き直されているため。旧版との見た目の確認は、#1 から #7 までを順に行った結果で代える) |

例(#7。#5 をマージしたあとの状態を基準にする場合):

```sh
VRT_BASE_DIR=<#6 までをマージした状態のビルド結果> npm run baseline
VRT_BASE_DIR=<#6 までをマージした状態のビルド結果> VRT_TARGET_DIR=<#7 のビルド結果> \
VRT_HEAD_COMPARE=0 VRT_EXPECT_LANG=en VRT_EXPECT_TITLE='data driven drawing.' \
VRT_EXPECT_MANIFEST=manifest.webmanifest npm test
```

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
| `VRT_EXPECT_FIGURES` | なし | 例 `5,11,4,23,11,23`。指定すると `content` は、ギャラリーごとの `figure` の数を基準ではなくこの値と照合し、キャプションと画像の対応を「基準の並びから一部を除いたもの」として判定する |
| `VRT_IGNORE_WHITESPACE` | `0` | `1` で、`content` の `body.innerText` を、空白(U+00A0 を含む)をすべて取り除いて比べる |
| `VRT_ASPECT_TOLERANCE` | `0.02` | `lightbox` で許容する、表示上の縦横比と実寸の縦横比の食い違いの割合。`off` で縦横比の検査をしない |
| `VRT_LIGHTBOX_SAMPLES` | `4` | `lightbox` でギャラリーごとに先頭から確認する枚数。`all` で全枚数(最後の1枚と縦長の最初の1枚は、この値によらず必ず確認する) |
| `VRT_HEIGHT_TOLERANCE` | `0` | `visual` で許容するページの高さの差(px)。許容内で高さが違うときは、幅が同じなら、上端から短い方の高さまでの共通の領域で画素を比べる(差のある画素の割合は `VRT_MAX_DIFF_RATIO` 以下) |
| `VRT_HEAD_COMPARE` | `1` | `0` で、`head` の基準との突き合わせを行わない |
| `VRT_EXPECT_LANG` / `VRT_EXPECT_TITLE` | なし | `head` の `lang`・`title` の期待値 |
| `VRT_EXPECT_HEAD_PRESENT` / `VRT_EXPECT_HEAD_ABSENT` | なし | head にあるべき・あってはならない要素の CSS セレクタ(`;` 区切り) |
| `VRT_EXPECT_MANIFEST` | なし | `present` / `absent` / manifest のパス。`absent` のとき `links` の manifest の検査も行わない |
| `VRT_PRODUCTION_HOSTS` | `data-driven-drawing.org,www.data-driven-drawing.org` | head の URL の検査で、比較対象のオリジンに読み替える本番ドメイン(カンマ区切り) |
| `VRT_EXTRA_BLOCK_HOSTS` | なし | 追加で遮断するホスト(カンマ区切り)。オフライン環境で Google Fonts を遮断したいときは `fonts.googleapis.com,fonts.gstatic.com` |
| `VRT_IGNORE_CONSOLE` | なし | `lightbox` で無視する console error の正規表現 |
| `VRT_CHROMIUM_PATH` | なし | Chromium の実行ファイル。未指定なら Playwright の既定(`PLAYWRIGHT_BROWSERS_PATH`)を使う |
| `VRT_MODE` | なし | `baseline` で、基準からスナップショットを作る。`npm run baseline` が設定する |

## 補足

- `visual` は、スナップショットがないと**失敗**します(実測値を新しい基準として書き込むことはしません)。先に `npm run baseline` を実行してください。
- 画像のWebP化のように、ピクセルが少しだけ変わるのが想定内のPRでは、`VRT_MAX_DIFF_RATIO` や `VRT_PIXEL_THRESHOLD` を上げて実行します。値を緩めたことは、PRの説明に書き残してください。
- スナップショットは Chromium・OS・フォントに依存します。基準の作成と比較は同じ環境で行ってください(Google Fonts の取得状況が変わると差が出ます)。
- 構成: `scripts/serve.mjs`(静的サーバー)、`scripts/extract-baseline.sh`(基準の取り出し)、`lib/`(環境変数の解決・ページ操作・head の要約・基準の記録の共通処理)、`tests/*.spec.mjs`。
