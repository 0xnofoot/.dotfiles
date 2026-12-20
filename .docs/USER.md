# Dotfiles 使用指南

安装完成后的系统配置、日常使用约定，以及 tmux 完整键位参考。安装步骤见 [README.md](README.md)。

---

## 1. macOS 首次运行：系统设置授权

> **平台限定**：以下内容（macism / im-select / Karabiner-Elements）**仅 macOS 需要**，Linux 上所有相关配置均已加守卫自动跳过，无需操作。

首次在 macOS 运行 `bash install.sh` 完成后，以下授权需手动在「系统设置 → 隐私与安全性」里补齐。

### 1.1 辅助功能（Accessibility）

| 应用 | 用途 |
|------|------|
| Karabiner-Elements | 低层按键重映射（首次启动会弹窗） |

### 1.2 输入监控（Input Monitoring）

| 应用 | 用途 |
|------|------|
| `karabiner_grabber` | Karabiner 抓取底层按键事件 |
| `karabiner_observer` | Karabiner 观察按键 |

Karabiner 首次安装会自动提示这两项，跟随向导即可。

### 1.3 屏蔽冲突的系统快捷键

- **Spotlight `Cmd+Space`**：系统设置 → 键盘 → 键盘快捷键 → Spotlight → 取消勾选 **显示 Spotlight 搜索**（让位给 Raycast / Alfred）

### 1.4 登录项

保持 Karabiner-Elements 开启（依赖后台服务）。

### 1.5 快速自检

```bash
# 二进制就位
which macism im-select

# 当前输入法 ID（切到中文后再跑一次，确认 ID 与 karabiner.json 匹配）
macism
```

### 1.6 验证顺序

1. `bash ~/.dotfiles/install.sh`
2. 首次启动各 App，按弹窗授权
3. 手动屏蔽 Spotlight
4. 重启 Karabiner 让规则生效：`launchctl kickstart -k gui/$(id -u)/org.pqrs.service.agent.karabiner_console_user_server`（或直接重启系统）

---

## 2. tmux 使用指南

当前 tmux 配置（插件 + 自定义键位）的完整使用方式。

- prefix = `C-s`
- `prefix+x` 表示先按 C-s 再按 x；`M-x` 表示 Alt/Option+x，**不需要 prefix**

### 2.1 键位速查表

| 键 | 行为 | 来源 |
|----|------|------|
| `M-h` / `M-j` / `M-k` / `M-l` | tmux pane 切换（左/下/上/右） | tmux 原生 |
| `M-n` | 新建 window（当前 pane 路径） | 内置（自绑） |
| `M-1` … `M-9` | 直接切到指定编号的 window | 内置（自绑） |
| `M-Tab` | 切到上一个 window | 内置（自绑） |
| `prefix+h` / `prefix+l` | 上一个 / 下一个 window | 内置（自绑） |
| `M-f` | 打开 / 关闭 floax 持久化 scratchpad（全局） | tmux-floax |
| `M-_` / `M-+` / `M-)` | popup 内缩小 / 放大 / 重置尺寸（只在 popup 内生效） | tmux-floax |
| `prefix+j` | tmux-jump 单字符定位 | tmux-jump |
| `prefix+m` / `prefix+M` | 标记 / 取消标记当前 pane | 内置（自绑） |
| `prefix+S` | 当前 pane 与 marked pane 互换（跨 window/session） | 内置（自绑） |
| `prefix+J` | 把 marked pane 拉进当前 window | 内置（自绑） |
| `prefix+y` | choose-buffer：浏览 / 粘贴 / 删除多剪贴板栈 | 内置（自绑） |
| `prefix+Ctrl-s` | resurrect 手动保存全部 session | tmux-resurrect |
| `prefix+Ctrl-r` | resurrect 手动恢复最近快照 | tmux-resurrect |

> 原生 `prefix+s` / `prefix+w` / `prefix+:` 等已批量 unbind，精简 prefix 表；如需 session 切换/命令提示等能力，自行 `bind` 或走 CLI。

### 2.2 tmux-floax 持久化 scratchpad

`M-f` 打开一个浮动 popup，**第一次**会建一个名为 `scratch` 的独立 session。再按 `M-f` 关闭，**shell 继续在后台跑**。

**杀手级场景**：把 `lazygit` 或 REPL 挂在里面，随叫随到。

```
# 第一次：M-f
# popup 里跑 lazygit
$ lazygit

# M-f 关闭（lazygit 仍在跑，只是 popup 隐藏了）
# 过 5 秒后需要看 git 状态：M-f
# lazygit 还在那里，光标位置都没变
```

**popup 内部的缩放键**（`session_name == scratch` 时才生效，外部按会透传给 shell）：

| 键 | 行为 |
|----|------|
| `M-_` | 缩小 popup |
| `M-+` | 放大 popup |
| `M-)` | 重置为 `@floax-width/height`（默认 80%/80%） |

**配置**（`tmux.conf` 插件块里）：`@floax-change-path true` 让每次打开都跟随当前 pane 路径，`@floax-session-name scratch` 定了 session 名。

**插件原生 chord 已全部禁用**：floax 原本在 popup 打开时会把 `C-M-s/b/f/r/e/d/u` 注册到 server root（server 全局生效、易误触且 lock 链路不可靠）。`tmux/scripts/floax-toggle.sh` 在每次 toggle 后立即 unbind 这 7 个 chord，并用上面的 `M-f/M-_/M-+/M-)` 替代。Shift+Alt 组合依赖 tmux `extended-keys on`（在 tmux.conf 顶部已开），让 kitty 的 CSI u 序列被识别为 `M-<shifted>`。

### 2.3 tmux-jump

按输入的**单字符**做光标瞬移，像 vim 的 EasyMotion。

**用法**：
- `prefix+j` → 屏幕变暗，光标变输入提示
- 按一个字符（比如 `/`）→ 屏幕上所有 `/` 位置出现 2 字母 hint
- 按 hint → 光标跳到那个位置（进入 copy-mode，可以继续 yank/select）

**场景**：
- copy-mode 里选长行，想精准跳到第 3 个 `=` —— `prefix+j` → `=` → 选 hint
- 快速 yank 某个单词，不想用 `/` 搜索

**依赖**：Ruby（macOS 自带）

### 2.4 Resurrect + Continuum

`tmux-resurrect` 负责 **save/restore**，`tmux-continuum` 负责**定时自动 save**（不自动 restore，避免启动时强制恢复旧布局）。

**手动操作（推荐主要走这两个）**：
- `prefix+Ctrl-s` —— 保存所有 session/window/pane 布局、工作目录、pane 内容快照到 `~/.local/share/tmux/resurrect/`
- `prefix+Ctrl-r` —— 从最近的快照恢复

**自动**：
- `@continuum-save-interval 15` —— 每 15 分钟后台存一次，crash / 忘按 `prefix+Ctrl-s` 时的安全网
- **启动不自动恢复** —— 新起的 tmux 就是空的，要恢复请 `prefix+Ctrl-r`

**nvim 自动重启**：`@resurrect-strategy-nvim 'session'` —— pane 里开着 nvim 时，恢复时 nvim 通过 `:mksession` 机制回到 buffer 和光标位置。

**pane 内容快照**（`@resurrect-capture-pane-contents on`）会把每个 pane 当前可见文本存进快照，恢复后能看到之前的 scrollback（只是当时屏幕可见部分，不是完整历史）。

**典型流程**：

```
# 场景 A：布局改乱了回滚
prefix+Ctrl-s    # 布局好的时候先存
... 瞎改一通 ...
prefix+Ctrl-r    # 一键还原

# 场景 B：机器重启 / tmux crash
tmux             # 空起（因为关了 auto restore）
prefix+Ctrl-r    # 手动拉回上次快照（continuum 的 15min auto-save 兜底）
```

### 2.5 Copy-mode 里的 vim-style 复制快捷键

`M-v` 进 copy-mode 后，除了标准的 `v` 选择 / `y` 复制选区之外，以下**无选区**直接复制：

| 按键 | 行为 |
|------|------|
| `yy` | 复制当前行 |
| `yw` / `ye` | 复制到下一个 word 结尾（即当前 word） |
| `yb` | 复制到上一个 word 开头 |
| `y.` | 复制到行尾 |
| `y,` | 复制到行首（第 0 列） |
| `yi<符号>` | 复制包围符号内部，支持 `"` `'` `` ` `` `(` `)` `[` `]` `{` `}` |

**工作原理**：`y` 在没有选区时会切到 `copy-mode-vi-yank` 子表，等下一个按键决定复制范围（类似 vim operator+motion）。`yi` 再切到 `copy-mode-vi-yank-inside` 子表等待符号输入。复制后自动写进 tmux buffer 栈和系统剪贴板。

**yi 的实现近似**：`jump-backward 左界 → cursor-right → begin-selection → jump-forward 右界 → cursor-left → copy`。不如 vim 的 text object 智能（不处理嵌套、跨行），但覆盖单行常见场景足够。

### 2.6 Buffer stack（`prefix+y`）

tmux 内部维护一个独立于系统剪贴板的 buffer 栈，每次 copy-mode 里 `y` 都会 push 一条，最多 50 条。

**`prefix+y`**（choose-buffer）：
- 列出栈里所有 buffer，右侧预览选中条的内容
- `Enter` 粘到当前 pane（等价于 `prefix+]` 粘最新，但可选任意条）
- `d` 删除光标所在条
- `/` fuzzy 搜索 buffer 内容
- `Escape` 取消

**联动系统剪贴板**：`set -g set-clipboard on` 让 yank 同时写进系统剪贴板和 tmux 栈，两边并行。

### 2.7 Pane marking 工作流

tmux 允许标记**最多 1 个** pane 作为"第二指针"，结合 swap/join 命令可以跨 window、跨 session 重新编排布局。

**键位**：
- `prefix+m` —— 标记当前 pane（pane border 上会多一个 `*`）
- `prefix+M` —— 取消标记
- `prefix+S` —— 当前 pane 和 marked pane 互换位置（跨 window / session）
- `prefix+J` —— 把 marked pane 拉过来作为当前 window 的新 pane

**典型场景**：

```
# window=main 里 pane 3 开着 test 运行
# 想把它拉到 window=logs 集中看
prefix+m                # 在 pane 3 标记
切到 window logs
prefix+J                # marked pane 变成 logs window 的新 pane
```

**原子 pane 互换**：两个 pane 分屏位置不爽，一边太窄：

```
prefix+m            # 标记 pane A
切到 pane B（比如 M-l）
prefix+S            # AB 互换
```

### 2.8 tpm 插件管理（走 CLI，不绑快捷键）

tpm 默认的 `prefix+I` / `prefix+U` / `prefix+Alt-u` 都在 `tmux.conf` 末尾 unbind 掉了。想管理插件就跑对应脚本：

| 操作 | 命令 |
|------|------|
| 安装 `@plugin` 声明的新插件 | `~/.config/tmux/plugins/tpm/bin/install_plugins` |
| 升级所有插件 | `~/.config/tmux/plugins/tpm/bindings/update_plugins all` |
| 升级单个插件 | `~/.config/tmux/plugins/tpm/bindings/update_plugins <repo-name>` |
| 清理从 `@plugin` 删除的插件 | `~/.config/tmux/plugins/tpm/bindings/clean_plugins` |

改了 `tmux.conf` 的 `@plugin` 列表后：

```bash
# 新增：加 @plugin 行 → 装
~/.config/tmux/plugins/tpm/bin/install_plugins

# 删除：去掉 @plugin 行 → 清
~/.config/tmux/plugins/tpm/bindings/clean_plugins

# 重载配置
tmux source-file ~/.config/tmux/tmux.conf
```

**注意**：`install.sh` 的 `tmux/.config.sh` 也会自动跑 `install_plugins`，所以走 `bash ~/.dotfiles/install.sh` 也能幂等安装插件（更新需要手动跑 `update_plugins all`）。

### 2.9 进一步调优（可选，不在本次安装范围）

如果发现这些高频操作不够快，可以在 `tmux.conf` 手加：

```tmux
# 带默认值的重命名
bind R command-prompt -I "#W" "rename-window '%%'"
bind , command-prompt -I "#S" "rename-session '%%'"

# 快速新建 session
bind C command-prompt -p "new session:" "new-session -d -s '%%' \; switch-client -t '%%'"

# 切最近两个 session
bind -n M-Backspace switch-client -l
```

### 2.10 常见问题

- **Alt 键不生效**：kitty 里确认 `macos_option_as_alt yes`（macOS）；终端模拟器如果把 Alt 当 Meta 转义，tmux 的 M-h 可能变成 `\eh` 然后丢失 —— 正常 kitty + tmux 组合不会
- **Shift+Alt+符号（M-+ / M-_ / M-) 等）按了透传给 shell，没被 tmux 拦下**：这类组合在 kitty 下走 CSI u 序列，tmux 默认关闭 extended-keys 所以不识别。tmux.conf 顶部的 `set -s extended-keys on` + `set -as terminal-features 'xterm*:extkeys'` 解这个问题。新改动没生效时先 `tmux kill-server` 重启一次 server（extended-keys 是 server 级 flag）。想验证 chord 能否到达 tmux：`tmux bind -n M-+ display-message "fired"` 然后按键看状态栏
- **prefix+Ctrl-s 按不出来**：prefix 就是 C-s，所以"按住 Ctrl 不放，按两次 s"。物理上就是 Ctrl+s+s
- **TPM 首次装后插件没加载**：跑 `~/.config/tmux/plugins/tpm/bin/install_plugins`，然后 `tmux source-file ~/.config/tmux/tmux.conf` 或 `tmux kill-server` 再起
- **floax popup 打不开**：确认 tmux >= 3.2（`tmux -V`），低版本不支持 display-popup
- **M-f 在 popup 内按了没关闭**：floax 用 session 名判断是否在 popup 内，确认 popup 里 `tmux display -p '#{session_name}'` 输出是 `scratch`
- **tmux-jump 无反应**：依赖 Ruby，`ruby --version` 验证（macOS 系统自带 /usr/bin/ruby；Linux 由 Brewfile 自动安装）

## 3. yazi 压缩打包

基于 [compress.yazi](https://github.com/KKV9/compress.yazi) 插件，`o` 子组：

| 键位 | 功能 |
|------|------|
| `o a` | 压缩选中文件（默认 zip） |
| `o p` | 密码压缩（zip/7z/rar） |
| `o l` | 指定压缩级别 |
| `o u` | 全选项（密码 + header 加密 + 级别） |

- 压缩时输入归档名，扩展名决定格式（`.zip` / `.7z` / `.tar.gz` / `.tar.xz` 等，共 10 种）
- 依赖：zip（macOS 自带，Linux 由 Brewfile 装）、7z（p7zip，Brewfile 已含）、tar/gzip/xz（系统自带）；rar 等冷门格式按需另装
- 解压用 yazi 内置（归档文件按 `o` 或回车触发 `extract`）

## 4. Pi 使用指南

Pi 使用 vim 键位（`@0xkahi/pi-vim-keys` + 本仓库的 `vim-enhance` 叠加层），leader 键为 `space`。

### 4.1 输入与提交

| 键 | 作用 |
|------|------|
| `enter` | 换行 |
| `shift+enter` | 提交。流式中提交会**插入**到当前任务（steer），模型可能因此忘掉原任务 |
| `alt+enter` | 提交为 **follow-up**：等 agent 做完手头的事再处理，不打断原任务 |
| `ctrl+e` | 撤回**还在排队**的消息（steering / follow-up）：整体退回输入框继续编辑，不中断当前生成（取代 pi 默认的 `alt+up`）。已被回复的那条不在队列里，要用 Session Tree 回退（见 4.3）；行尾跳转改用 `end` |
| `上` / `下` | 翻历次输入（输入框为空、或光标在行首时）；多行草稿里则是移动光标。INSERT 和 NORMAL 下都能用；历史只存内存，重启 pi 就没了 |
| `escape` | 回 NORMAL / 取消 pending 操作；NORMAL 下再按一次打开 Session Tree |
| `ctrl+c` | **停止当前会话**（中断生成/取消正在跑的 bash；排队中的消息会退回输入框，输入框内容不会被清）。500ms 内**再按一次 = 退出 pi**（首次会在输入框边框提示） |

### 4.2 翻看输出（fullscreen 模式，默认即是）

| 键 | 作用 |
|------|------|
| `ctrl+j` / `ctrl+k` | 任意模式下（含 INSERT）下翻 / 上翻半页 |
| `ctrl+d` / `ctrl+u` | NORMAL 下下翻 / 上翻半页 |
| `space z` | 进入 ALT-S 滚动模式（底边框显示 `ALT-S`） |
| `j` / `k` | ALT-S：逐行下 / 上 |
| `shift+j` / `shift+k`、`ctrl+d` / `ctrl+u` | ALT-S：半页下 / 上 |
| `gg` / `G` | ALT-S：跳到顶 / 底 |
| `space /` | ALT-S：搜索转录 |
| `i` / `escape` | ALT-S：退出滚动模式 |

### 4.3 Session Tree 与选择器

| 键 | 作用 |
|------|------|
| `space w` | 打开 Session Tree（NORMAL 下双击 `escape` 也可以） |
| `ctrl+j` / `ctrl+k` | 下移 / 上移一项（到头循环） |
| `ctrl+shift+j` / `ctrl+shift+k` | 翻页 |
| `ctrl+u` | 树内只看 user 消息（撤回自己发过的输入时很好用） |
| `ctrl+x` | 复制选中条目的文本到剪贴板 |

**撤回"已经发出去、还没回复 / 已经回完"的那条输入**：树里选中那条 user 消息 → 回车 → 选 `No summary`。pi 会把 leaf 移到它的父节点（该条从上下文摘除，`/status` 占用随之下降），并把**原文自动回填输入框**，改完直接重发。

### 4.4 上下文与自动压缩

- 四个 magpie 模型按 500k 上下文配置，**达到 400k 自动压缩**（保留最近 20k 不摘要）；`/compact` 手动压缩，`/status` 查看当前占用。
- 触发点 = `contextWindow − reserveTokens`。若模型实际支持的窗口不是 500k，同时改 `pi/models.json` 的 `contextWindow` 和 `pi/settings.json` 里对应模型的 `reserveTokens`。

### 4.5 中途插话

Pi 默认会把流式中插入的消息当成新任务，容易丢掉原任务。两种避免方式：

- 用 `alt+enter` 排队（见 4.1），原任务跑完再处理新消息；
- 或直接插话，但写明"做完这个继续原来的"。全局规则 `pi/AGENTS.md` 已要求模型把插话视为**追加**而非替换。

### 4.6 让 pi 使唤 Claude Code / Codex

`pi-subagents` 包提供子代理，直接点名 profile 即可（不用记命令）：

| profile | 谁 | 权限 | 环境 |
|---|---|---|---|
| `claude-env` | Claude Code CLI | 只读，无工具 | ✅ 完整继承 shell env |
| `claude-env-writer` | Claude Code CLI | `acceptEdits`，Read/Write/Edit/Glob/Grep（无 Bash） | ✅ 完整继承 shell env |
| `claude-code` / `claude-code-writer` | 同上（包内置） | 同上 | ⚠️ env 白名单，模型名会被剥掉 |
| `codex-exec` / `codex-exec-writer` | Codex CLI | 只读 / 可写 | 需本机 Codex 已登录 |

用法示例：

```
用 claude-env-writer 修 src/foo.ts 的 xxx，只让它改这一个文件
用 claude-env 分析这段代码：……
用 claude-code-writer with model group/fusion:high 重构 xxx
```

- **优先用 `claude-env*`**（本仓库 `pi/agents/` 自带）：它们完整继承 `zsh/local.zsh` 导出的 `ANTHROPIC_MODEL`、`CLAUDE_CODE_MAX_CONTEXT_TOKENS` 等，所以模型、500k 窗口都跟你日常 `claude` 一致，不必每次传 model。包内置的 `claude-code*` 只透传 env 白名单（凭据在内、模型名不在内），不显式传 model 就会退回 Claude 内置默认模型而被网关拒。
- 子代理都是**异步**的：Pi 先返回、跑完自动唤醒它汇报。`/subagents-fleet` 看全部、运行中按 `ctrl+o` 看实时细节，`/subagents-stop` 停、resume 续跑。
- `claude-env*` 走通用 runner，结果是 best-effort：**父会话必须自己复核 diff**（内置 adapter 才有 JSONL 结算与 limits）。
- 你的 `claude` 目前经 `ANTHROPIC_BASE_URL` 接 magpie，本机没有 Anthropic 登录；要真用 Claude 订阅得先在 `claude` 里登录。网关只认 `group/fusion`，`fusion-lite`/`fusion-ultra` 走这条路会被判 unrecognized_model。
