#!/bin/bash
set -e
: "${DOTFILES_DIR:?must be set by install.sh}"
# 链接全局规则、模型、全局设置、快捷键和 Vim 插件配置，保留 Pi 的其余数据。

PI_DST="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
mkdir -p "$PI_DST"
for name in AGENTS.md models.json settings.json keybindings.json extensions/pi-vim-keys/config.json extensions/vim-enhance.ts; do
    src="$DOTFILES_DIR/pi/$name"
    dst="$PI_DST/$name"
    [[ -f "$src" ]] || { printf '找不到 Pi 配置文件：%s\n' "$src" >&2; exit 1; }
    [[ "$src" -ef "$dst" ]] && continue
    mkdir -p "$(dirname "$dst")"
    rm -f "$dst"
    ln -s "$src" "$dst"
    printf "  \033[36m%-25s\033[0m \033[2m→\033[0m \033[2;3mpi/%s\033[0m\n" "$dst" "$name"
done
# 旧文件名 vim-escape-tree.ts 已并入 vim-enhance.ts，清理残留 symlink 避免重复加载
legacy="$PI_DST/extensions/vim-escape-tree.ts"
if [[ -L "$legacy" ]]; then
    rm -f "$legacy"
    printf "  已移除旧扩展链接：%s\n" "$legacy"
fi
