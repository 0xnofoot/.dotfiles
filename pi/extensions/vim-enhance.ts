import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey, parseKey, TuiAltScreen } from "@earendil-works/pi-tui";

// ============================================================================
// Vim 增强层：包装 @0xkahi/pi-vim-keys 的 modal editor。
// 包本身只有 dd/yy/x/visual 等基础命令，这里补齐：
//   1. operator (d/c/y) + motion (w b e 0 $ G gg f/F h l j k ' , . H/J/K/L/W/E/B)
//   2. operator + text object (ci( da" diw ci{ ...)
//   3. insert 模式 autopairs（对齐 nvim 的 nvim-autopairs）
//   4. visual 模式 c、normal 模式 ' → %（对齐 nvim keymaps）
// 实现方式：motion 直接转发给包内引擎执行，范围算好后用包内 visual 模式
// 驱动 d/y，从而复用它的 register / undo / 光标钳制逻辑。
// ============================================================================

const motions = [
  ["ctrl+shift+h", "h"],
  ["ctrl+shift+j", "j"],
  ["ctrl+shift+k", "k"],
  ["ctrl+shift+l", "l"],
] as const;

// Match the editing motions in ~/.dotfiles/nvim/lua/config/keymaps.lua.
const repeatedMotions: Record<string, readonly [string, number]> = {
  H: ["h", 3],
  J: ["j", 5],
  K: ["k", 5],
  L: ["l", 3],
  W: ["w", 3],
  E: ["e", 3],
  B: ["b", 3],
};

// Zero-width cursor style: bar = typing modes, block = command modes.
const cursorShapes: Record<string, string> = {
  INSERT: "\x1b[6 q",
  REPLACE: "\x1b[6 q",
  NORMAL: "\x1b[2 q",
  VISUAL: "\x1b[2 q",
  "V-LINE": "\x1b[2 q",
  "ALT-S": "\x1b[2 q",
};
const encodeCursor = (mode: string): string | undefined =>
  cursorShapes[mode.split(/\s/)[0].replace(/_/g, "-").toUpperCase()];

// ----------------------------------------------------------------------------
// 缓冲区几何 helpers（pi Editor 的 cursor 写入是内部的，与包内
// movement-controller 的做法一致：直接改 state 并清 cursor 记忆字段）
// ----------------------------------------------------------------------------
type Pos = { line: number; col: number };
type VimEngineLike = {
  getPendingKey?(): unknown;
  getVisualSelectionRange?(): { end: Pos } | undefined;
};
type EditorState = { lines: string[]; cursorLine: number; cursorCol: number };
type Internals = {
  state?: EditorState;
  moveCursor?: (deltaLine: number, deltaCol: number) => void;
  lastAction?: unknown;
  preferredVisualCol?: unknown;
  snappedFromCursorCol?: unknown;
};
type VimEditor = {
  modeLabel: string;
  actionHandlers: Map<string, unknown>;
  onCtrlD?: () => void;
  // pi 的中断处理器（InteractiveMode 赋给 defaultEditor.onEscape）：流式中 abort 并把
  // 排队的消息放回输入框，bash 运行中则取消 bash。ctrl+c 首按复用它。
  onEscape?: () => void;
  handleInput(data: string): void;
  getCursor(): Pos;
  getLines(): string[];
  // pi Editor 的私有方法；NORMAL 下方向键翻历史要用，调用前做存在性守卫。
  navigateHistory?: (direction: number) => void;
};

const cmp = (a: Pos, b: Pos): number => a.line - b.line || a.col - b.col;
const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v));

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const lastGraphemeStart = (s: string): number => {
  let i = 0;
  for (const g of segmenter.segment(s)) i = g.index;
  return i;
};
// 严格位于 p 之前的最后一个 grapheme 的起点（exclusive end → visual inclusive end）。
const prevPos = (ls: string[], p: Pos): Pos | null => {
  if (p.col > 0)
    return {
      line: p.line,
      col: lastGraphemeStart((ls[p.line] ?? "").slice(0, p.col)),
    };
  if (p.line > 0)
    return { line: p.line - 1, col: lastGraphemeStart(ls[p.line - 1] ?? "") };
  return null;
};
const toOffset = (ls: string[], p: Pos): number => {
  let o = 0;
  for (let i = 0; i < p.line; i++) o += (ls[i] ?? "").length + 1;
  return o + p.col;
};
const toPos = (ls: string[], off: number): Pos => {
  for (let i = 0; i < ls.length; i++) {
    const len = (ls[i] ?? "").length;
    if (off <= len) return { line: i, col: off };
    off -= len + 1;
  }
  return { line: ls.length - 1, col: (ls[ls.length - 1] ?? "").length };
};

// ----------------------------------------------------------------------------
// text objects
// ----------------------------------------------------------------------------
const BRACKET_OBJECTS: Record<string, [string, string]> = {
  "(": ["(", ")"],
  ")": ["(", ")"],
  b: ["(", ")"],
  "{": ["{", "}"],
  "}": ["{", "}"],
  B: ["{", "}"],
  "[": ["[", "]"],
  "]": ["[", "]"],
  "<": ["<", ">"],
  ">": ["<", ">"],
};
const QUOTE_OBJECTS: Record<string, string> = {
  '"': '"',
  "'": "'",
  "`": "`",
  q: '"',
};

// 跨行寻找包围光标的最内层括号对；光标在开/闭括号上也算 inside。
const bracketRange = (
  ls: string[],
  cur: Pos,
  open: string,
  close: string,
  around: boolean,
) => {
  const text = ls.join("\n");
  const at = toOffset(ls, cur);
  let depth = 0,
    o = -1;
  for (let i = at; i >= 0; i--) {
    const c = text[i];
    if (c === close && i !== at) depth++;
    else if (c === open) {
      if (depth === 0) {
        o = i;
        break;
      }
      depth--;
    }
  }
  if (o < 0) return null;
  depth = 0;
  let c = -1;
  for (let i = o + 1; i < text.length; i++) {
    if (text[i] === open) depth++;
    else if (text[i] === close) {
      if (depth === 0) {
        c = i;
        break;
      }
      depth--;
    }
  }
  if (c < 0) return null;
  return {
    start: toPos(ls, around ? o : o + 1),
    end: toPos(ls, around ? c + 1 : c),
  };
};

// 引号对象按 vim 惯例只在当前行内配对；around 附带尾随空白（无尾随则取前导）。
const quoteRange = (ls: string[], cur: Pos, q: string, around: boolean) => {
  const line = ls[cur.line] ?? "";
  const idx: number[] = [];
  for (let i = 0; i < line.length; i++) if (line[i] === q) idx.push(i);
  let pair: [number, number] | null = null;
  for (let k = 0; k + 1 < idx.length; k += 2) {
    const a = idx[k],
      b = idx[k + 1];
    if ((a <= cur.col && cur.col <= b) || a > cur.col) {
      pair = [a, b];
      break;
    }
  }
  if (!pair) return null;
  let s = around ? pair[0] : pair[0] + 1;
  let e = around ? pair[1] + 1 : pair[1];
  if (around) {
    const e0 = e;
    while (e < line.length && (line[e] === " " || line[e] === "\t")) e++;
    if (e === e0)
      while (s > 0 && (line[s - 1] === " " || line[s - 1] === "\t")) s--;
  }
  return { start: { line: cur.line, col: s }, end: { line: cur.line, col: e } };
};

const prevCodePointStart = (line: string, i: number): number => {
  if (i >= 2) {
    const a = line.charCodeAt(i - 2),
      b = line.charCodeAt(i - 1);
    if (a >= 0xd800 && a <= 0xdbff && b >= 0xdc00 && b <= 0xdfff) return i - 2;
  }
  return i - 1;
};

// iw/aw/iW/aW：word = 字母数字下划线，WORD = 非空白；标点自成一段。
const wordRange = (ls: string[], cur: Pos, big: boolean, around: boolean) => {
  const line = ls[cur.line] ?? "";
  if (!line) return null;
  const kindAt = (i: number): string => {
    const cp = line.codePointAt(i);
    if (cp === undefined) return "space";
    const ch = String.fromCodePoint(cp);
    if (/\s/.test(ch)) return "space";
    if (big) return "word";
    return /[\p{L}\p{N}_]/u.test(ch) ? "word" : "punct";
  };
  let col = cur.col;
  if (col >= line.length) col = lastGraphemeStart(line);
  const kind = kindAt(col);
  let s = col,
    e = col;
  while (s > 0) {
    const ps = prevCodePointStart(line, s);
    if (kindAt(ps) !== kind) break;
    s = ps;
  }
  while (e < line.length && kindAt(e) === kind)
    e += String.fromCodePoint(line.codePointAt(e)!).length;
  if (around) {
    const e0 = e;
    while (e < line.length && /\s/.test(line[e])) e++;
    if (e === e0) while (s > 0 && /\s/.test(line[s - 1])) s--;
  }
  return { start: { line: cur.line, col: s }, end: { line: cur.line, col: e } };
};

const textObject = (spec: string, cur: Pos, ls: string[]) => {
  const around = spec[0] === "a";
  const obj = spec[1];
  if (obj === "w" || obj === "W")
    return wordRange(ls, cur, obj === "W", around);
  const quote = QUOTE_OBJECTS[obj];
  if (quote) return quoteRange(ls, cur, quote, around);
  const bracket = BRACKET_OBJECTS[obj];
  if (bracket) return bracketRange(ls, cur, bracket[0], bracket[1], around);
  return null;
};

// normal 模式 ' → vim %（nvim keymaps 同款）：找当前行光标处/之后第一个括号并跳到配对。
const BRACKET_MATCH: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  ")": "(",
  "]": "[",
  "}": "{",
};
const matchBracket = (ls: string[], cur: Pos): Pos | null => {
  const line = ls[cur.line] ?? "";
  let i = cur.col;
  while (i < line.length && !BRACKET_MATCH[line[i]]) i++;
  if (i >= line.length) return null;
  const ch = line[i];
  const text = ls.join("\n");
  const at = toOffset(ls, { line: cur.line, col: i });
  let depth = 0;
  if ("([{".includes(ch)) {
    for (let j = at + 1; j < text.length; j++) {
      if (text[j] === ch) depth++;
      else if (text[j] === BRACKET_MATCH[ch]) {
        if (depth === 0) return toPos(ls, j);
        depth--;
      }
    }
  } else {
    for (let j = at - 1; j >= 0; j--) {
      if (text[j] === ch) depth++;
      else if (text[j] === BRACKET_MATCH[ch]) {
        if (depth === 0) return toPos(ls, j);
        depth--;
      }
    }
  }
  return null;
};

// ----------------------------------------------------------------------------
// autopairs（insert 模式）
// ----------------------------------------------------------------------------
const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  '"': '"',
  "'": "'",
  "`": "`",
};
const CLOSERS = new Set([")", "]", "}", '"', "'", "`"]);
// tmux/kitty 可能把 shift+符号 报成 CSI-u，这里还原成字面字符。
const SHIFTED_SYMBOLS: Record<string, string> = {
  "shift+9": "(",
  "shift+0": ")",
  "shift+[": "{",
  "shift+]": "}",
  "shift+'": '"',
  "shift+`": "~",
  "shift+,": "<",
  "shift+.": ">",
  "shift+;": ":",
  "shift+/": "?",
  "shift+1": "!",
  "shift+2": "@",
  "shift+4": "$",
  "shift+5": "%",
  "shift+6": "^",
  "shift+7": "&",
  "shift+8": "*",
  "shift+-": "_",
  "shift+=": "+",
  "shift+\\": "|",
};
const printableChar = (data: string): string | null => {
  if (data.length === 1 && data >= " " && data !== "\x7f") return data;
  const p = parseKey(data) ?? "";
  const shifted = /^shift\+([a-z])$/.exec(p);
  if (shifted) return shifted[1].toUpperCase();
  if (SHIFTED_SYMBOLS[p]) return SHIFTED_SYMBOLS[p];
  if (p === "space") return " ";
  if (p.length === 1) return p;
  return null;
};

// ----------------------------------------------------------------------------
// operator 语义表
// ----------------------------------------------------------------------------
const LINEWISE_MOTIONS = new Set(["j", "k", "J", "K", "G", "gg"]);
const INCLUSIVE_MOTIONS = new Set(["e", "E", "$", "l", "L", ".", "'"]);
const isInclusive = (target: string): boolean =>
  INCLUSIVE_MOTIONS.has(target) || target[0] === "f" || target[0] === "F";

type TuiLike = {
  requestRender(): void;
  terminal: { write(data: string): void };
};

export function enhanceVimEditor(editor: object, tui: TuiLike): void {
  const vim = editor as unknown as VimEditor;
  const internal = editor as unknown as Internals;
  const actions = vim.actionHandlers;
  // VimModalEditor 的 private engine 字段（运行时可访问）：避让包内自己的
  // pending chord（f_/g_/s_ 等），并读取 visual 选择范围。
  const engine = (editor as { engine?: VimEngineLike }).engine;
  const enginePending = (): boolean => engine?.getPendingKey?.() != null;
  const handle = vim.handleInput.bind(vim);
  const tuiWrite = (out: string): void => {
    try {
      tui.terminal.write(out);
    } catch {}
  };
  const render = (): void => tui.requestRender();
  const state = (): EditorState | undefined => internal.state;
  const lines = (): string[] => vim.getLines();
  const cursor = (): Pos => vim.getCursor();
  const setCursor = (p: Pos): void => {
    const st = state();
    if (!st) return;
    const line = clamp(Math.floor(p.line), 0, st.lines.length - 1);
    const col = clamp(Math.floor(p.col), 0, (st.lines[line] ?? "").length);
    internal.lastAction = null;
    internal.preferredVisualCol = null;
    internal.snappedFromCursorCol = null;
    st.cursorLine = line;
    st.cursorCol = col;
  };
  const moveCursor = (dc: number): void => {
    if (typeof internal.moveCursor === "function") internal.moveCursor(0, dc);
    else setCursor({ line: cursor().line, col: cursor().col + dc });
  };

  // --- operator pending 状态（包内 sequencer 之外的独立状态机） ---
  let opPending = "";
  // Ctrl+C：pi 原生是“第一次清空输入框、500ms 内第二次退出”，而 vim-keys 的
  // normal 模式根本不会把未处理的键转发给 CustomEditor，导致 normal 下按了没反应。
  // 这里改为任意模式统一处理：**第一次 = 停止当前会话**（复用 pi 的 onEscape：流式中
  // abort 且排队消息回到输入框、bash 运行中取消 bash；不清空输入框，空闲时无副作用），
  // 500ms 内第二次 = 退出 pi。
  let ctrlCArmedAt = 0;
  let ctrlCTimer: ReturnType<typeof setTimeout> | undefined;
  // 退出提示直接拼到编辑器下边框的 modeLabel 上（固定高度，不会顶动视图）。
  let exitHintOn = false;
  const clearExitHint = (): void => {
    clearTimeout(ctrlCTimer);
    ctrlCTimer = undefined;
    exitHintOn = false;
  };
  const onCtrlC = (): void => {
    const now = Date.now();
    opPending = "";
    if (now - ctrlCArmedAt < 500) {
      ctrlCArmedAt = 0;
      clearExitHint();
      // CustomEditor.onCtrlD → InteractiveMode.handleCtrlD → shutdown()；
      // “编辑器为空才退出”只在 CustomEditor.handleInput 分发层检查，这里绕过它。
      const exit =
        vim.onCtrlD ?? (actions.get("app.exit") as (() => void) | undefined);
      if (typeof exit === "function") exit();
      return;
    }
    ctrlCArmedAt = now;
    exitHintOn = true;
    // 首按 = 停止当前会话。查找顺序与 CustomEditor 一致（onEscape 优先于 actionHandlers）。
    const interrupt =
      vim.onEscape ??
      (actions.get("app.interrupt") as (() => void) | undefined);
    if (typeof interrupt === "function") interrupt();
    render();
    // 窗口过期（没按第二次）就自动撤掉提示。
    clearTimeout(ctrlCTimer);
    ctrlCTimer = setTimeout(() => {
      ctrlCArmedAt = 0;
      clearExitHint();
      try {
        render();
      } catch {}
    }, 500);
  };
  // 把 pending chord 追加到包的模式标签上，如 " NORMAL d_ " / " NORMAL ci_ "。
  const labelDesc = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(editor),
    "modeLabel",
  );
  if (labelDesc?.get) {
    const baseGet = labelDesc.get;
    Object.defineProperty(editor, "modeLabel", {
      configurable: true,
      get: () => {
        const label = String(baseGet.call(editor));
        if (exitHintOn)
          return `${label.replace(/\s+$/, "")} Ctrl+C again to exit `;
        return opPending
          ? `${label.replace(/\s+$/, "")} ${opPending}_ `
          : label;
      },
    });
  }

  // 转发 motion 给包内引擎执行（f/F/gg 是包内 chord，逐键喂入）。
  const runMotion = (target: string): boolean => {
    const repeat = repeatedMotions[target];
    if (repeat) {
      for (let i = 0; i < repeat[1]; i++) handle(repeat[0]);
      return true;
    }
    if (target === ",") {
      handle("0");
      return true;
    }
    if (target === ".") {
      handle("$");
      return true;
    }
    if (target === "gg") {
      handle("g");
      handle("g");
      return true;
    }
    if ((target[0] === "f" || target[0] === "F") && target.length === 2) {
      handle(target[0]);
      handle(target[1]);
      return true;
    }
    if (target === "'") {
      const t = matchBracket(lines(), cursor());
      if (t) setCursor(t);
      return true;
    }
    if (target.length === 1 && "hjklwbe0$G".includes(target)) {
      handle(target);
      return true;
    }
    return false;
  };

  // linewise 删除后回到 insert。bottom = 删除范围是否触及旧缓冲区末行：
  // 触及则光标落在新末行，o 往下开；否则 O 往上开（vim cc/cG/Vc 语义）。
  const insertAfterLineDelete = (bottom: boolean): void => {
    const ls = lines();
    if (ls.length === 1 && ls[0] === "") handle("i");
    else handle(bottom ? "o" : "O");
  };

  // 用包内 visual 模式执行 charwise 操作，复用 register/undo。
  const finishCharwise = (op: string, selStart: Pos, selEnd: Pos): void => {
    if (cmp(selEnd, selStart) < 0) {
      if (op === "c") handle("i");
      return;
    }
    setCursor(selStart);
    handle("v");
    setCursor(selEnd);
    handle(op === "y" ? "y" : "d");
    if (op === "c") handle("i");
    else if (op === "y") setCursor(selStart);
  };

  const applyOperator = (op: string, target: string): void => {
    if (!state()) return;
    // dd / yy 走包内原生 chord；cc = 清空本行内容并进入 insert。
    if (target === op) {
      if (op === "d") {
        handle("d");
        handle("d");
      } else if (op === "y") {
        handle("y");
        handle("y");
      } else {
        handle("0");
        handle("v");
        handle("$");
        handle("d");
        handle("i");
      }
      return;
    }
    if ((target[0] === "i" || target[0] === "a") && target.length === 2) {
      const r = textObject(target, cursor(), lines());
      if (!r) return;
      if (cmp(r.start, r.end) >= 0) {
        if (op === "c") handle("i");
        return;
      }
      const end = prevPos(lines(), r.end);
      if (end) finishCharwise(op, r.start, end);
      else if (op === "c") handle("i");
      return;
    }
    const start = cursor();
    if (!runMotion(target)) return;
    const end = cursor();
    setCursor(start);
    if (LINEWISE_MOTIONS.has(target)) {
      const bottom = Math.max(start.line, end.line) >= lines().length - 1;
      handle("V");
      setCursor(end);
      if (op === "y") {
        handle("y");
        setCursor(cmp(start, end) < 0 ? start : end);
      } else {
        handle("d");
        if (op === "c") insertAfterLineDelete(bottom);
      }
      return;
    }
    const inclusive = isInclusive(target);
    let selStart: Pos;
    let selEnd: Pos | null;
    if (cmp(end, start) > 0) {
      selStart = start;
      selEnd = inclusive ? end : prevPos(lines(), end);
    } else if (cmp(end, start) < 0) {
      selStart = end;
      selEnd = inclusive ? start : prevPos(lines(), start);
    } else {
      // dw 在行尾最后一个词上：vim 语义是删到行尾。
      const line = lines()[start.line] ?? "";
      if ((target === "w" || target === "W") && start.col < line.length) {
        selStart = start;
        selEnd = prevPos(lines(), { line: start.line, col: line.length });
      } else {
        if (op === "c") handle("i");
        return;
      }
    }
    if (!selEnd) {
      if (op === "c") handle("i");
      return;
    }
    finishCharwise(op, selStart, selEnd);
  };

  // insert 模式 autopairs：开括号补全、闭括号 skip-over、空对退格双删。
  const autopair = (data: string): boolean => {
    const st = state();
    if (!st) return false;
    const line = st.lines[st.cursorLine] ?? "";
    const col = st.cursorCol;
    const prev = col > 0 ? line[col - 1] : "";
    const next = col < line.length ? line[col] : "";
    if (matchesKey(data, "backspace")) {
      if (prev && PAIRS[prev] && PAIRS[prev] === next) {
        handle(data); // 删开括号
        handle("\x1b[3~"); // delete-forward 删闭括号
        return true;
      }
      return false;
    }
    const ch = printableChar(data);
    if (!ch) return false;
    if (CLOSERS.has(ch) && next === ch) {
      moveCursor(1);
      return true;
    }
    const close = PAIRS[ch];
    if (!close) return false;
    if (ch === '"' || ch === "'" || ch === "`") {
      // 词内撇号（don't）、转义、紧跟已有引号时不配对。
      if (prev && (/[\p{L}\p{N}_]/u.test(prev) || prev === "\\" || prev === ch))
        return false;
      if (next && !/[\s)\]}>,;.:]/.test(next)) return false;
    } else if (next && /[\p{L}\p{N}_]/u.test(next)) {
      return false;
    }
    handle(ch);
    handle(close);
    moveCursor(-1);
    return true;
  };

  // Half-page scroll of the transcript, sized like tmux copy-mode. Returns
  // false when the TUI is not alt-screen, so the caller must not swallow keys
  // that pi still needs to handle (ctrl+j = newline in regular TUI mode).
  const scrollHalf = (down: boolean): boolean => {
    if (!(tui instanceof TuiAltScreen)) return false;
    tui.scrollBy(
      (down ? 1 : -1) * Math.max(1, Math.floor((tui.terminal.rows - 4) / 2)),
    );
    tui.requestRender();
    return true;
  };

  vim.handleInput = (data) => {
    const mode = String(vim.modeLabel).trim().split(/\s/)[0];
    const shape = encodeCursor(mode);
    if (shape) tuiWrite(shape);
    if (matchesKey(data, "ctrl+c")) {
      onCtrlC();
      render();
      return;
    }
    if (mode !== "NORMAL" && opPending) opPending = "";
    // Pending chords render as "NORMAL d_"; let Vim cancel those first.
    if (mode === "NORMAL" && matchesKey(data, "escape")) {
      if (opPending) {
        opPending = "";
        render();
        return;
      }
      const tree = actions.get("app.session.tree");
      if (typeof tree === "function") return tree();
    }
    // ctrl+j/k scroll the transcript in EVERY mode, INSERT included. Hoisted
    // above the modal split because INSERT returns early below. ctrl+d/u stay
    // modal-only so pi's INSERT editing (delete-to-line-start, delete-char)
    // keeps working. `data !== "\n"` guards legacy terminals where ctrl+j and
    // Enter are both 0x0a.
    if (
      (data !== "\n" && matchesKey(data, "ctrl+j")) ||
      matchesKey(data, "ctrl+k")
    ) {
      if (scrollHalf(matchesKey(data, "ctrl+j"))) return;
    }
    const modal = /^(NORMAL|VISUAL|V-LINE|ALT-S)$/.test(mode);
    if (!modal) {
      if (mode === "INSERT" && autopair(data)) return;
      return handle(data);
    }
    // ctrl+e = app.message.dequeue（把排队中的消息退回输入框，不中断生成）。包只在
    // INSERT 回落未处理的键，NORMAL/VISUAL 下会像 ctrl+c 一样掉进黑洞，这几个模式里
    // 直接调动作；ALT-S 是滚动模式，不拦。
    if (mode !== "ALT-S" && matchesKey(data, "ctrl+e")) {
      const dequeue = actions.get("app.message.dequeue");
      if (typeof dequeue === "function") return dequeue();
    }

    // operator pending：可打印键继续组 chord，其余键取消 chord 后照常处理。
    if (opPending) {
      const ch = printableChar(data);
      if (ch) {
        const next = opPending + ch;
        const target = next.slice(1);
        if (
          target === "i" ||
          target === "a" ||
          target === "f" ||
          target === "F" ||
          target === "g"
        ) {
          opPending = next;
          render();
          return;
        }
        opPending = "";
        applyOperator(next[0], target);
        render();
        return;
      }
      opPending = "";
      render();
    }

    // tmux can deliver Shift+letter as CSI-u rather than an ASCII uppercase letter.
    const shifted = /^shift\+([a-z])$/.exec(parseKey(data) ?? "");
    const key = shifted ? shifted[1].toUpperCase() : data;
    // Remaining half-page keys: ctrl+d/u in any modal mode, plus shift+j/k
    // inside ALT-S (the dedicated scroll mode).
    const altScreenScroll = mode === "ALT-S" && (key === "J" || key === "K");
    if (
      matchesKey(data, "ctrl+d") ||
      matchesKey(data, "ctrl+u") ||
      altScreenScroll
    ) {
      if (scrollHalf(matchesKey(data, "ctrl+d") || key === "J")) return;
    }
    // NORMAL 下包把 ↑/↓ 当成 k/j 动作自己消费（vim-modal-editor 只在 INSERT 才把
    // 未处理的键回落给 pi），单行输入里等于废键。pi 原生语义是“翻输入历史”，这里
    // 在输入为单行时把方向键改走历史（草稿会被 pi 暂存，↓ 翻回最新时恢复）；
    // 多行草稿仍交给包移动光标。navigateHistory 是 pi 私有方法，缺失时不拦截。
    if (
      mode === "NORMAL" &&
      (matchesKey(data, "up") || matchesKey(data, "down")) &&
      lines().length <= 1 &&
      typeof vim.navigateHistory === "function"
    ) {
      vim.navigateHistory(matchesKey(data, "up") ? -1 : 1);
      render();
      return;
    }
    if (mode === "NORMAL" || mode === "VISUAL" || mode === "V-LINE") {
      if (
        mode === "NORMAL" &&
        !opPending &&
        !enginePending() &&
        (key === "d" || key === "c" || key === "y")
      ) {
        // 包内 chord（f_ / g_ 等）pending 时不截胡，否则 fc、gg 会被拆掉。
        opPending = key;
        render();
        return;
      }
      for (const [binding, motion] of motions) {
        if (matchesKey(data, binding)) return handle(motion);
      }
      const repeat = repeatedMotions[key];
      if (repeat) {
        for (let i = 0; i < repeat[1]; i++) handle(repeat[0]);
        return;
      }
      if (key === "," || key === ".") return handle(key === "," ? "0" : "$");
      if (key === "'") {
        const t = matchBracket(lines(), cursor());
        if (t) {
          setCursor(t);
          render();
        }
        return;
      }
      if (mode === "NORMAL") {
        if (matchesKey(data, "ctrl+r")) return handle("U");
        if (key === "D" || key === "C") {
          handle("v");
          handle("$");
          handle("d");
          if (key === "C") handle("A");
          return;
        }
      } else if (key === "c") {
        // visual c：包内只有 d/y，这里 d 后按选择类型回到 insert。
        const linewise = mode === "V-LINE";
        const sel = linewise ? engine?.getVisualSelectionRange?.() : undefined;
        const bottom = sel
          ? sel.end.line >= lines().length - 1
          : cursor().line >= lines().length - 1;
        handle("d");
        if (linewise) insertAfterLineDelete(bottom);
        else handle("i");
        return;
      }
    }
    handle(key);
  };
}

export default function (pi: ExtensionAPI) {
  let pending: ReturnType<typeof setTimeout> | undefined;
  pi.on("session_shutdown", () => clearTimeout(pending));

  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    const ui = ctx.ui;

    // The package installs its editor in a separate session_start handler.
    pending = setTimeout(() => {
      const previous = ui.getEditorComponent();
      if (!previous) return;

      ui.setEditorComponent((tui, theme, kb) => {
        const editor = previous(tui, theme, kb);
        if (
          !("modeLabel" in editor && "actionHandlers" in editor) ||
          !(editor.actionHandlers instanceof Map)
        )
          return editor;
        enhanceVimEditor(editor, tui);
        return editor;
      });
    }, 0);
  });
}
