#!/usr/bin/env bash
# 基準のコミットを一時ディレクトリへ取り出し、そのパスを標準出力の最後の行に出す。
#
# 使い方:
#   scripts/extract-baseline.sh [コミット(既定 63f3087)] [出力先ディレクトリ]
#
# 例:
#   VRT_BASE_DIR=$(scripts/extract-baseline.sh) npm run baseline
#
# 出力先を省略すると mktemp -d で新しい一時ディレクトリを作る。
# 指定した出力先は、存在しないか空でなければならない(既存のファイルを上書きしない)。
set -euo pipefail

commit="${1:-63f3087}"
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! repo_root="$(git -C "$script_dir" rev-parse --show-toplevel 2>/dev/null)"; then
  echo "エラー: git レポジトリの中で実行してください" >&2
  exit 1
fi

if ! git -C "$repo_root" rev-parse --verify --quiet "${commit}^{commit}" >/dev/null; then
  echo "エラー: コミットが見つかりません: ${commit}" >&2
  exit 1
fi

if [ $# -ge 2 ]; then
  out="$2"
  mkdir -p "$out"
  if [ -n "$(ls -A "$out")" ]; then
    echo "エラー: 出力先が空ではありません: ${out}" >&2
    exit 1
  fi
else
  out="$(mktemp -d "${TMPDIR:-/tmp}/ddd-baseline.XXXXXX")"
fi
out="$(cd "$out" && pwd)"

git -C "$repo_root" archive "$commit" | tar -x -C "$out"

if [ ! -f "$out/index.html" ]; then
  echo "エラー: ${commit} のルートに index.html がありません" >&2
  exit 1
fi

echo "基準 ${commit} を取り出しました" >&2
echo "$out"
