# ------------------
# default config
# ------------------

# 历史记录中有重复命令时，移除旧的
setopt HIST_IGNORE_ALL_DUPS

# 从 WORDCHARS 中移除路径分隔符
WORDCHARS=${WORDCHARS//[\/]/}

# 禁用每次 precmd 时自动重绑 widget，适用于
# zsh-autosuggestions 作为 ~/.zimrc 最后一个模块的情况
ZSH_AUTOSUGGEST_MANUAL_REBIND=1

# ------------------
# 自定义配置
# ------------------

export TMP_DIR=$HOME/.tmp

if [ ! -d "$TMP_DIR" ]; then
    mkdir "$TMP_DIR"
    echo "make ~/.tmp"
fi

# prompt — 在 vim.zsh 的 zvm_after_init() 中初始化，
# 避免与 zsh-vi-mode 的 zle-keymap-select 钩子冲突（FUNCNEST 溢出）
export STARSHIP_CONFIG="$HOME/.config/zsh/starship/starship.toml"

# editor
export EDITOR='nvim'

# locale — 强制 UTF-8，避免远端 LANG=C 时 zsh/starship 把中文和 Nerd Font
# 图标渲染成下划线。kitten ssh 不转发 LANG，在 env.zsh 里 export 让本地
# 远端 zsh 都自带 UTF-8，不依赖 sshd AcceptEnv。远端需已生成 en_US.UTF-8
# （Ubuntu/Debian 上 sudo locale-gen en_US.UTF-8）
export LANG=en_US.UTF-8
export LC_ALL=en_US.UTF-8

# XDG — 统一配置目录，让 macOS 上的 lazygit 等工具也使用 ~/.config/<app>
# 而非各自的系统默认路径（如 ~/Library/Application Support/lazygit）
export XDG_CONFIG_HOME="$HOME/.config"

# Homebrew PATH — 仅在未初始化时执行。
# HOMEBREW_PREFIX 由 `brew shellenv` 导出；若已设置，说明 shellenv
# 已运行过（如 macOS 的 /etc/zprofile 或重复 source 本文件）。
if [[ -z "$HOMEBREW_PREFIX" ]]; then
    if [[ -x /home/linuxbrew/.linuxbrew/bin/brew ]]; then
        eval "$(/home/linuxbrew/.linuxbrew/bin/brew shellenv)"
    elif [[ -x /opt/homebrew/bin/brew ]]; then
        eval "$(/opt/homebrew/bin/brew shellenv)"
    elif [[ -x /usr/local/bin/brew ]]; then
        eval "$(/usr/local/bin/brew shellenv)"
    fi
fi

# ------------------
# fpath 自愈 — 丢弃继承来的 FPATH 快照
# ------------------
# zsh 启动时若环境里已有 FPATH，就不再用编译期默认 fpath，而是直接拿它当 fpath，
# 并且后续对 fpath 的改动会持续回写并导出给子进程。于是嵌套 zsh / tmux server /
# 从旧 shell 里起的任何进程都带着一份"fpath 快照"，brew upgrade zsh 之后快照里的
# Cellar/zsh/<旧版本>/share/zsh/functions 已被删除，compinit / add-zsh-hook /
# is-at-least / _main_complete 等内置函数全部找不到（报
# "function definition file not found"，补全整体失效）。
# 本配置从不导出 FPATH，所以继承到的值一律视为陈旧快照：取消导出，fpath 回到
# 当前 zsh 二进制的编译期默认值（随版本自动跟随），继承值里仍然存在的用户目录
# （zim 模块、kitty 补全、fzf-tab 等）按原顺序保留在前面。
# 放在 Homebrew PATH 之后：保证 `zsh` 解析到实际运行的 brew zsh（5.9.3），
# 而不是系统 /bin/zsh，默认 fpath 指向的函数库才与当前二进制匹配。
_zsh_fix_fpath() {
    [[ ${(t)FPATH} == *export* ]] || return
    local -a inherited=("${(@)fpath}")
    local -a clean=("${(@f)$(env -u FPATH "${commands[zsh]:-zsh}" -f -c 'print -rl -- $fpath' 2>/dev/null)}")
    (( ${#clean} )) || return
    local extra=() d
    for d in "${inherited[@]}"; do
        [[ -d $d ]] && (( ! ${clean[(Ie)$d]} )) && extra+=("$d")
    done
    fpath=("${extra[@]}" "${clean[@]}")
    typeset +x FPATH
}
_zsh_fix_fpath
unfunction _zsh_fix_fpath

# path
export PATH=$PATH:$HOME/.local/bin

# trash-cli (keg-only，需手动加入 PATH)
if [[ -d /opt/homebrew/opt/trash-cli/bin ]]; then
    export PATH="/opt/homebrew/opt/trash-cli/bin:$PATH"
elif [[ -d /home/linuxbrew/.linuxbrew/opt/trash-cli/bin ]]; then
    export PATH="/home/linuxbrew/.linuxbrew/opt/trash-cli/bin:$PATH"
fi

# 注：zoxide / starship / fzf / atuin 等 init-script 的缓存初始化已集中到
# optimization.zsh。所有启动性能相关的优化（init 缓存、RVM 懒加载等）都在
# 那个文件里统一管理。

# 关闭 zoxide doctor 的位置检查：我们把 zoxide init 放到 optimization.zsh
# 做启动缓存，不在 ~/.zshrc 末尾，每次子进程返回时 zoxide 会 stderr 打警告
export _ZO_DOCTOR=0

