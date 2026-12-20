---
name: claude-env
description: Claude Code CLI 只读分析，完整继承 shell 环境（ANTHROPIC_* / CLAUDE_CODE_* 全部透传，模型与上下文窗口沿用 zsh/local.zsh 的设置）；不编辑文件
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
    - "plan"
    - "--tools"
    - ""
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

只分析交给你的 handoff，不要编辑文件、不要请求更大权限。用简洁的中文给出结论，并指出依据。

本 profile 故意不写 `adapter`：pi-subagents 的 code-owned 适配器只透传白名单 env
（凭据类在内、ANTHROPIC_MODEL / ANTHROPIC_DEFAULT_*_MODEL / CLAUDE_CODE_MAX_CONTEXT_TOKENS
不在内），会让 claude 退回内置默认模型。通用 external-cli runner 没有 allowlist，
继承完整父环境，所以模型、上下文窗口都按 shell 里的设置走。代价是没有 JSONL 结算与
limits，结果为 best-effort。
