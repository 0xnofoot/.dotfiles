#!/usr/bin/env bash
# pi-vim-keys 扩展集成测试：搭一个临时 sandbox（symlink 真实包），
# 用真实的 pi-tui Editor + @0xkahi/pi-vim-keys VimEngine 跑 vim-harness.ts。
# 升级 @0xkahi/pi-vim-keys 后必须重跑：bash pi/tests/run.sh
set -euo pipefail
: "${DOTFILES_DIR:=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"

PI_HOME="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
E2E_DIR=$(ls -d "$PI_HOME"/install/releases/*/node_modules/@earendil-works >/dev/null 2>&1 \
  && ls -d "$PI_HOME"/install/releases/*/node_modules | tail -1)
[ -n "$E2E_DIR" ] || { echo "找不到 pi release node_modules（$PI_HOME/install/releases/*）"; exit 1; }
[ -d "$PI_HOME/npm/node_modules/@0xkahi/pi-vim-keys" ] || { echo "pi-vim-keys 未安装（先跑 install.sh / pi 启动一次）"; exit 1; }

SANDBOX=$(mktemp -d)
trap 'rm -rf "$SANDBOX"' EXIT
mkdir -p "$SANDBOX/node_modules/@0xkahi"
ln -s "$E2E_DIR/@earendil-works" "$SANDBOX/node_modules/@earendil-works"
# 必须物理拷贝：bun 按 realpath 解析，symlink 会让包内 import 找不到 pi-tui
cp -R "$PI_HOME/npm/node_modules/@0xkahi/pi-vim-keys" "$SANDBOX/node_modules/@0xkahi/pi-vim-keys"
ln -s "$PI_HOME/npm/node_modules/zod" "$SANDBOX/node_modules/zod" 2>/dev/null || true
cp "$DOTFILES_DIR/pi/extensions/vim-enhance.ts" "$SANDBOX/vim-enhance.ts"
cp "$DOTFILES_DIR/pi/tests/vim-harness.ts" "$SANDBOX/harness.ts"

cd "$SANDBOX"
bun harness.ts
