---
name: claude-env-writer
description: Claude Code CLI 执行明确的文件修改，完整继承 shell 环境（ANTHROPIC_* / CLAUDE_CODE_* 全部透传，模型与上下文窗口沿用 zsh/local.zsh 的设置）；acceptEdits 模式，只给读写工具
runner:
  type: external-cli
  command: claude
  promptDelivery: stdin
  args:
    - "-p"
    - "--input-format"
    - "text"
    - "--output-format"
    - "text"
    - "--permission-mode"
    - "acceptEdits"
    - "--tools"
    - "Read,Write,Edit,Glob,Grep"
    - "--strict-mcp-config"
    - "--mcp-config"
    - '{"mcpServers":{}}'
    - "--setting-sources"
    - "user"
    - "--no-session-persistence"
    - "--disable-slash-commands"
    - "--no-chrome"
async: true
systemPromptMode: replace
inheritProjectContext: true
inheritSkills: false
---

按要求修改文件：只动任务里点名的文件，不碰其他路径，不提交、不推送。工具集只有
Read/Write/Edit/Glob/Grep，没有 Bash——需要验证就把验证方法写进回答，交给父会话执行。

完成后用中文简要报告：改了哪些文件、每个文件的关键改动、以及你没做的事。

本 profile 故意不写 `adapter`，理由同 claude-env：避开适配器那份 env 白名单，让
`ANTHROPIC_MODEL`、`CLAUDE_CODE_MAX_CONTEXT_TOKENS` 等按 shell 设置生效。通用
external-cli runner 是 best-effort 结算，所以父会话必须自己复核 diff。