/**
 * The keys of one shortcut, as they are drawn: `["g", "i"]` is pressed one
 * after the other, `["mod", "K"]` together. `mod` is ⌘ on a Mac and Ctrl
 * elsewhere.
 */
export interface Shortcut {
  readonly keys: readonly string[];
  readonly label: string;
}

export type ModKey = "⌘" | "Ctrl";

/** Draws a shortcut's keys, such as `⌘K` or `g i`. */
export const formatKeys = (keys: readonly string[], mod: ModKey): string =>
  keys.includes("mod")
    ? keys
        .map((key) => (key === "mod" ? mod : key))
        .join(mod === "⌘" ? "" : " ")
    : keys.join(" ");

/** The shortcut map from docs/keyboard.md, limited to what is built. */
export const shortcuts = {
  palette: { keys: ["mod", "K"], label: "Command palette" },
  help: { keys: ["?"], label: "Shortcut help" },
  goToMyIssues: { keys: ["g", "i"], label: "Go to My Issues" },
  goToConnections: { keys: ["g", "c"], label: "Go to Connections" },
  move: { keys: ["j", "/", "k"], label: "Move focus down or up" },
  open: { keys: ["o"], label: "Open in Provider (new tab)" },
  close: { keys: ["Esc"], label: "Close the panel or menu" },
} as const satisfies Record<string, Shortcut>;
