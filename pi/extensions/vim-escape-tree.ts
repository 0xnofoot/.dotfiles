import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { matchesKey, parseKey, TuiAltScreen } from "@earendil-works/pi-tui";

const motions = [
  ["ctrl+shift+h", "h"], ["ctrl+shift+j", "j"],
  ["ctrl+shift+k", "k"], ["ctrl+shift+l", "l"],
] as const;

// Match the editing motions in ~/.dotfiles/nvim/lua/config/keymaps.lua.
const repeatedMotions: Record<string, readonly [string, number]> = {
  H: ["h", 3], J: ["j", 5], K: ["k", 5], L: ["l", 3],
  W: ["w", 3], E: ["e", 3], B: ["b", 3],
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
        if (!("modeLabel" in editor && "actionHandlers" in editor) ||
            !(editor.actionHandlers instanceof Map)) return editor;

        const actions = editor.actionHandlers;
        const handle = editor.handleInput.bind(editor);
        const tuiWrite = (out: string): void => { try { tui.terminal.write(out); } catch {} };
        editor.handleInput = (data) => {
          const mode = String(editor.modeLabel).trim();
          const shape = encodeCursor(mode);
          if (shape) tuiWrite(shape);
          // Pending chords render as "NORMAL d_"; let Vim cancel those first.
          if (mode === "NORMAL" && matchesKey(data, "escape")) {
            const tree = actions.get("app.session.tree");
            if (typeof tree === "function") return tree();
          }
          const modal = /^(NORMAL|VISUAL|V-LINE|ALT-S)(?:\s|$)/.test(mode);
          if (!modal) return handle(data);

          // tmux can deliver Shift+letter as CSI-u rather than an ASCII uppercase letter.
          const shifted = /^shift\+([a-z])$/.exec(parseKey(data) ?? "");
          const key = shifted ? shifted[1].toUpperCase() : data;
          // Ctrl+d/u/j/k: half-page scroll, mirroring tmux copy-mode.
          const scrolling = tui instanceof TuiAltScreen &&
            (matchesKey(data, "ctrl+d") || matchesKey(data, "ctrl+u") ||
             (data !== "\n" && matchesKey(data, "ctrl+j")) || matchesKey(data, "ctrl+k"));
          if (scrolling) {
            const down = matchesKey(data, "ctrl+d") || matchesKey(data, "ctrl+j");
            tui.scrollBy((down ? 1 : -1) * Math.max(1, Math.floor((tui.terminal.rows - 4) / 2)));
            tui.requestRender();
            return;
          }
          if (mode === "NORMAL" || mode === "VISUAL" || mode === "V-LINE") {
            for (const [binding, motion] of motions) {
              if (matchesKey(data, binding)) return handle(motion);
            }
            const repeat = repeatedMotions[key];
            if (repeat) {
              for (let i = 0; i < repeat[1]; i++) handle(repeat[0]);
              return;
            }
            if (key === "," || key === ".") return handle(key === "," ? "0" : "$");
            if (mode === "NORMAL") {
              if (matchesKey(data, "ctrl+r")) return handle("U");
              if (key === "D" || key === "C") {
                handle("v");
                handle("$");
                handle("d");
                if (key === "C") handle("A");
                return;
              }
            }
          }
          handle(key);
        };
        return editor;
      });
    }, 0);
  });
}
