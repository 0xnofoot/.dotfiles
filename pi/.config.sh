#!/bin/bash
set -e
: "${DOTFILES_DIR:?must be set by install.sh}"
# 只链接模型配置、全局设置和快捷键，保留 Pi 的凭据、目录缓存、安装文件和会话数据。

PI_DST="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
mkdir -p "$PI_DST"
for name in models.json settings.json keybindings.json; do
    src="$DOTFILES_DIR/pi/$name"
    dst="$PI_DST/$name"
    [[ -f "$src" ]] || { printf '找不到 Pi 配置文件：%s\n' "$src" >&2; exit 1; }
    [[ "$src" -ef "$dst" ]] && continue
    rm -f "$dst"
    ln -s "$src" "$dst"
    printf "  \033[36m%-25s\033[0m \033[2m→\033[0m \033[2;3mpi/%s\033[0m\n" "$dst" "$name"
done
