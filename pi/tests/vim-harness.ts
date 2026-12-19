import { Editor } from "@earendil-works/pi-tui";
import { VimEngine } from "./node_modules/@0xkahi/pi-vim-keys/src/engine/vim-engine.ts";
import { ConfigLoader } from "./node_modules/@0xkahi/pi-vim-keys/src/config-loader.ts";
import { formatModeLabel } from "./node_modules/@0xkahi/pi-vim-keys/src/utils/vim-mode.util.ts";
import { enhanceVimEditor } from "./vim-enhance.ts";

let treeCalls = 0;
let exits = 0;
let interrupts = 0;
let dequeues = 0;
Object.defineProperty(Editor.prototype, "modeLabel", {
  configurable: true,
  get(this: any) {
    const engine: VimEngine = this.__engine;
    return engine
      ? formatModeLabel(engine.getMode(), engine.getPendingKey() ?? undefined)
      : " NORMAL ";
  },
});

function fresh(): Editor {
  const tui: any = {
    terminal: { write() {}, rows: 24, columns: 80 },
    requestRender() {},
    getShowHardwareCursor() {
      return false;
    },
  };
  const theme: any = { borderColor: (s: string) => s };
  const ed: any = new Editor(tui, theme);
  ed.focused = true;
  ed.actionHandlers = new Map<string, unknown>([
    [
      "app.session.tree",
      () => {
        treeCalls++;
      },
    ],
    [
      "app.message.dequeue",
      () => {
        dequeues++;
      },
    ],
  ]);
  ed.onCtrlD = () => {
    exits++;
  };
  ed.onEscape = () => {
    interrupts++;
  };
  const config = new ConfigLoader();
  const engine = new VimEngine({
    editor: ed,
    tui,
    fallback: (d: string) => (Editor.prototype as any).handleInput.call(ed, d),
    submit: (d: string) => (Editor.prototype as any).handleInput.call(ed, d),
    lineMode: "multi",
    config,
    onAction: () => false,
    leaderSequences: config.leaderKeyAppKeySequences,
    getSelectionStyle: (t: string) => t,
    isFocused: () => ed.focused,
    notifyChange: () => {},
    requestRender: () => {},
    isHardwareCursorEnabled: () => false,
  } as any);
  ed.__engine = engine;
  ed.engine = engine;
  ed.handleInput = (d: string) => engine.handleInput(d);
  enhanceVimEditor(ed, tui);
  return ed;
}

const SPECIAL: Record<string, string> = {
  "<Esc>": "\x1b",
  "<BS>": "\x7f",
  "<Del>": "\x1b[3~",
  "<CR>": "\r",
};

function type(ed: any, keys: string[]) {
  for (const k of keys) {
    if (SPECIAL[k]) {
      ed.handleInput(SPECIAL[k]);
      continue;
    }
    for (const ch of k) ed.handleInput(ch);
  }
}
const text = (ed: any) => ed.getLines().join("\n");
const pos = (ed: any) => {
  const c = ed.getCursor();
  return `${c.line}:${c.col}`;
};
const mode = (ed: any) => String(ed.modeLabel).trim();

let pass = 0,
  fail = 0;
const pending: Promise<void>[] = [];
function tA(name: string, fn: (ed: any) => Promise<void>) {
  const ed = fresh();
  pending.push(
    fn(ed).then(
      () => {
        pass++;
        console.log(`  ok   ${name}`);
      },
      (e: any) => {
        fail++;
        console.log(`  FAIL ${name}: ${e?.message}`);
      },
    ),
  );
}
const HINT = "Ctrl+C again to exit";
const hintOn = (ed: any): boolean => String(ed.modeLabel).includes(HINT);
// 底层模式（取标签首词）：提示开启时标签会变为 "NORMAL Ctrl+C again to exit"，
// 用这个断言真实 vim 模式，不受提示后缀影响。
const modeTok = (ed: any): string => String(ed.modeLabel).trim().split(/\s/)[0];
function t(name: string, fn: (ed: any) => void) {
  const ed = fresh();
  try {
    fn(ed);
    pass++;
    console.log(`  ok   ${name}`);
  } catch (e: any) {
    fail++;
    console.log(`  FAIL ${name}: ${e?.message}`);
    try {
      console.log(
        `       text=${JSON.stringify(text(ed))} cursor=${pos(ed)} mode=${JSON.stringify(mode(ed))}`,
      );
    } catch {}
  }
}
function eq(a: unknown, b: unknown, what = "") {
  if (a !== b)
    throw new Error(
      `${what} expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`,
    );
}

// ---- autopairs ----
t("autopair (  → () with cursor between", (ed) => {
  type(ed, ["i", "("]);
  eq(text(ed), "()");
  eq(pos(ed), "0:1");
  eq(mode(ed), "INSERT");
});
t("autopair typed word inside parens, ) skip-over", (ed) => {
  type(ed, ["i", "(", "foo", ")"]);
  eq(text(ed), "(foo)");
  eq(pos(ed), "0:5");
});
t("autopair backspace deletes empty pair", (ed) => {
  type(ed, ["i", "(", "<BS>"]);
  eq(text(ed), "");
});
t("autopair quote pairs after space", (ed) => {
  type(ed, ["i", "hi", " ", '"']);
  eq(text(ed), 'hi ""');
  eq(pos(ed), "0:4");
});
t("no autopair for apostrophe inside word", (ed) => {
  type(ed, ["i", "don", "'", "t"]);
  eq(text(ed), "don't");
});
t("no autopair ( before word char", (ed) => {
  type(ed, ["i", "foo"]);
  (ed as any).handleInput("\x1b");
  type(ed, ["0", "i", "("]);
  eq(text(ed), "(foo");
});

// ---- text objects ----
const parenLine = (ed: any) => {
  type(ed, ["i", "foo(bar)baz"]);
};
t("ci( leaves empty pair, insert mode", (ed) => {
  parenLine(ed);
  type(ed, ["<Esc>", "0", "f", "(", "c", "i", "("]);
  eq(text(ed), "foo()baz");
  eq(pos(ed), "0:4");
  eq(mode(ed), "INSERT");
});
t("di( in normal mode", (ed) => {
  parenLine(ed);
  type(ed, ["<Esc>", "0", "f", "(", "d", "i", "("]);
  eq(text(ed), "foo()baz");
  eq(mode(ed), "NORMAL");
});
t("da( removes parens too", (ed) => {
  parenLine(ed);
  type(ed, ["<Esc>", "0", "f", "(", "d", "a", "("]);
  eq(text(ed), "foobaz");
});
t("yank with y i( then P", (ed) => {
  parenLine(ed);
  type(ed, ["<Esc>", "0", "f", "(", "y", "i", "(", "$", "P"]);
  eq(text(ed), "foo(bar)bazbar");
});
t('di" on quoted text', (ed) => {
  type(ed, ["i", "say", " ", '"', "hi", '"', " ok"]);
  eq(text(ed), 'say "hi" ok');
  type(ed, ["<Esc>", "0", "f", '"', "d", "i", '"']);
  eq(text(ed), 'say "" ok');
});
t("ciw replaces word", (ed) => {
  type(ed, ["i", "foo bar baz"]);
  type(ed, ["<Esc>", "0", "c", "i", "w", "X"]);
  eq(text(ed), "X bar baz");
});
t("daw removes trailing space", (ed) => {
  type(ed, ["i", "foo bar baz"]);
  type(ed, ["<Esc>", "0", "d", "a", "w"]);
  eq(text(ed), "bar baz");
});
t("multiline ci(", (ed) => {
  ed.setText("a (b\nc) d");
  type(ed, ["gg", "f", "c", "c", "i", "("]);
  eq(text(ed), "a () d");
  eq(mode(ed), "INSERT");
});
t("curly + square objects", (ed) => {
  ed.setText("x = arr[1,2] { k }");
  type(ed, ["0", "f", "[", "d", "i", "]"]);
  eq(text(ed), "x = arr[] { k }");
  type(ed, ["f", "{", "d", "a", "}"]);
  eq(text(ed), "x = arr[] ");
});

// ---- operator + motion ----
t("dw", (ed) => {
  type(ed, ["i", "one two three", "<Esc>", "0", "d", "w"]);
  eq(text(ed), "two three");
});
t("dw on last word deletes to EOL", (ed) => {
  type(ed, ["i", "one two", "<Esc>", "0", "w", "d", "w"]);
  eq(text(ed), "one ");
});
t("db backward", (ed) => {
  type(ed, ["i", "one two", "<Esc>", "0", "w", "d", "b"]);
  eq(text(ed), "two");
});
t("de inclusive word end", (ed) => {
  type(ed, ["i", "one two", "<Esc>", "0", "d", "e"]);
  eq(text(ed), " two");
});
t("d$ inclusive", (ed) => {
  type(ed, ["i", "hello", "<Esc>", "0", "d", "$"]);
  eq(text(ed), "");
});
t("d, = d0", (ed) => {
  type(ed, ["i", "hello", "<Esc>", "d", ","]);
  eq(text(ed), "o");
});
t("cw enters insert", (ed) => {
  type(ed, ["i", "one two", "<Esc>", "0", "c", "w", "X"]);
  eq(text(ed), "Xtwo"); // vim cw consumes trailing space
  eq(mode(ed), "INSERT");
});
t("cc clears line into insert", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "j", "c", "c", "X"]);
  eq(text(ed), "l1\nX\nl3");
});
t("dd/yy native chords still work", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "d", "d"]);
  eq(text(ed), "l2\nl3");
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "y", "y", "G", "p"]);
  eq(text(ed), "l1\nl2\nl3\nl1");
});
t("dgg / dG linewise", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["G", "d", "g", "g"]);
  eq(text(ed), "");
});
t("cG linewise change", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "c", "G", "X"]);
  eq(text(ed), "X");
});
t("dfx inclusive find", (ed) => {
  type(ed, ["i", "hello world", "<Esc>", "0", "d", "f", "w"]);
  eq(text(ed), "orld");
});
t("dj linewise down", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "d", "j"]);
  eq(text(ed), "l3");
});
t("d' = d%", (ed) => {
  ed.setText("(abc)");
  type(ed, ["0", "d", "'"]);
  eq(text(ed), "");
});
t("' jumps to matching bracket", (ed) => {
  ed.setText("(abc)");
  type(ed, ["0", "'"]);
  eq(pos(ed), "0:4");
});
t("dW = 3w (nvim parity)", (ed) => {
  ed.setText("a b c d");
  type(ed, ["0", "d", "W"]);
  eq(text(ed), "d");
});

// ---- visual ----
t("visual c deletes selection into insert", (ed) => {
  type(ed, ["i", "hello world", "<Esc>", "0", "v", "l", "l", "c", "X"]);
  eq(text(ed), "Xlo world"); // v l l selects "hel" (inclusive)
});
t("V-LINE c clears lines into insert", (ed) => {
  ed.setText("l1\nl2\nl3");
  type(ed, ["g", "g", "V", "j", "c", "X"]);
  eq(text(ed), "X\nl3");
});
t("visual y leaves text intact (package surround untouched)", (ed) => {
  type(ed, ["i", "word", "<Esc>", "0", "v", "$", "y"]);
  eq(text(ed), "word");
  eq(mode(ed), "NORMAL");
});

// ---- pending label + cancel ----
t("pending label renders like package chords", (ed) => {
  type(ed, ["d"]);
  eq(mode(ed), "NORMAL d_");
  type(ed, ["i"]);
  eq(mode(ed), "NORMAL di_");
  type(ed, ["<Esc>"]);
  eq(mode(ed), "NORMAL");
  eq(treeCalls, 0, "escape with pending must not open tree");
});
t("escape without pending opens tree (existing feature)", (ed) => {
  type(ed, ["<Esc>"]);
  eq(treeCalls, 1);
});

// ---- ctrl+c exit ----
t(
  "ctrl+c in NORMAL: first press keeps text, second within window exits",
  (ed) => {
    exits = 0;
    type(ed, ["i", "keep me", "<Esc>"]);
    type(ed, ["\x03"]);
    eq(text(ed), "keep me", "first ctrl+c must not clear editor");
    eq(exits, 0, "single ctrl+c must not exit");
    eq(hintOn(ed), true, "first press shows hint in mode label");
    type(ed, ["\x03"]);
    eq(exits, 1, "double ctrl+c must exit");
    eq(hintOn(ed), false, "second press clears hint");
  },
);
t("ctrl+c in INSERT: same arm/exit, no clear", (ed) => {
  exits = 0;
  type(ed, ["i", "draft"]);
  type(ed, ["\x03"]);
  eq(text(ed), "draft");
  eq(modeTok(ed), "INSERT");
  eq(exits, 0);
  type(ed, ["\x03"]);
  eq(exits, 1);
});
t("ctrl+c first press interrupts (pi onEscape), second exits", (ed) => {
  exits = 0;
  interrupts = 0;
  type(ed, ["i", "running", "<Esc>"]);
  type(ed, ["\x03"]);
  eq(interrupts, 1, "first ctrl+c must call the interrupt handler");
  eq(exits, 0, "single press must not exit");
  eq(text(ed), "running", "interrupt must not clear the editor");
  type(ed, ["\x03"]);
  eq(exits, 1, "second press within window exits");
  eq(interrupts, 1, "exit press must not interrupt again");
});
tA("ctrl+c interrupts again after the exit window expires", async (ed) => {
  // 用局部计数器：tA 在 await 期间后续同步用例会继续跑，全局 exits/interrupts 会被串扰。
  let localExits = 0;
  let localInterrupts = 0;
  ed.onCtrlD = () => {
    localExits++;
  };
  ed.onEscape = () => {
    localInterrupts++;
  };
  // 不先按 <Esc>：INSERT 下的 escape 也会落到 onEscape，会污染计数。
  type(ed, ["i", "keep"]);
  type(ed, ["\x03"]);
  eq(localInterrupts, 1);
  await new Promise((r) => setTimeout(r, 650));
  type(ed, ["\x03"]);
  eq(localInterrupts, 2, "stale window must re-arm and interrupt, not exit");
  eq(localExits, 0);
  eq(text(ed), "keep");
});
t("ctrl+c cancels pending operator", (ed) => {
  exits = 0;
  type(ed, ["i", "abc", "<Esc>", "d"]);
  type(ed, ["\x03"]);
  eq(modeTok(ed), "NORMAL");
  type(ed, ["l"]);
  eq(text(ed), "abc", "pending d must be cancelled, l must not delete");
});

// ---- ctrl+e: 撤回排队消息 (app.message.dequeue) ----
t("ctrl+e in NORMAL fires dequeue (package alone would drop it)", (ed) => {
  dequeues = 0;
  type(ed, ["i", "draft", "<Esc>"]);
  type(ed, ["\x05"]);
  eq(dequeues, 1, "NORMAL ctrl+e must reach app.message.dequeue");
  eq(text(ed), "draft", "dequeue must not touch the draft");
});
t("ctrl+e in VISUAL fires dequeue", (ed) => {
  dequeues = 0;
  type(ed, ["i", "abc", "<Esc>", "v"]);
  eq(modeTok(ed), "VISUAL");
  type(ed, ["\x05"]);
  eq(dequeues, 1);
});
t(
  "ctrl+e keeps other chords intact (no accidental dequeue on 'e' motion)",
  (ed) => {
    dequeues = 0;
    type(ed, ["i", "aaa bbb ccc", "<Esc>", "0"]);
    const before = text(ed);
    type(ed, ["e", "e"]);
    eq(dequeues, 0, "plain e motion must not fire dequeue");
    eq(text(ed), before);
  },
);
tA(
  "ctrl+c hint auto-clears after 500ms window (no second press)",
  async (ed) => {
    exits = 0;
    type(ed, ["i", "keep", "<Esc>"]);
    type(ed, ["\x03"]);
    eq(hintOn(ed), true, "hint shown after first press");
    await new Promise((r) => setTimeout(r, 650));
    eq(hintOn(ed), false, "hint must auto-clear after window");
    eq(exits, 0, "must not exit without second press");
    // window expired → next press re-arms, does NOT exit
    type(ed, ["\x03"]);
    eq(exits, 0, "press after expiry re-arms, not exit");
    eq(hintOn(ed), true);
  },
);

// ---- existing behaviour regression ----
t("H = 3h, . = $", (ed) => {
  type(ed, ["i", "abcdefghij"]);
  type(ed, ["<Esc>", "."]);
  eq(pos(ed), "0:10");
  type(ed, ["H"]);
  eq(pos(ed), "0:7");
});
t("C = change to EOL (existing)", (ed) => {
  type(ed, ["i", "hello", "<Esc>", "0", "C", "X"]);
  eq(text(ed), "X");
});

await Promise.all(pending);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
