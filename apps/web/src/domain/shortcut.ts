import { Schema } from "effect";

/**
 * The keys of one shortcut, as they are drawn: `["g", "i"]` is pressed one
 * after the other, `["mod", "K"]` together. `mod` is ⌘ on a Mac and Ctrl
 * elsewhere.
 */
export interface Shortcut {
  readonly keys: readonly string[];
  readonly label: string;
}

/** ⌘ on a Mac, Ctrl elsewhere. */
export const ModKey = Schema.Literals(["⌘", "Ctrl"]);

export type ModKey = typeof ModKey.Type;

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
  create: { keys: ["c"], label: "Create Issue" },
  goToMyIssues: { keys: ["g", "i"], label: "Go to My Issues" },
  goToUnassigned: { keys: ["g", "u"], label: "Go to Unassigned" },
  goToSources: {
    keys: ["g", "s"],
    label: "Go to Sources (follow or unfollow)",
  },
  goToConnections: { keys: ["g", "c"], label: "Go to Connections" },
  move: { keys: ["j", "/", "k"], label: "Move focus down or up" },
  moveColumn: {
    keys: ["h", "/", "l"],
    label: "Move focus to the column on the left or right (Board)",
  },
  detail: { keys: ["Enter"], label: "Open the detail panel" },
  changeStatus: { keys: ["s"], label: "Change Status" },
  comment: { keys: ["m"], label: "Write a Comment" },
  open: { keys: ["o"], label: "Open in Provider (new tab)" },
  undo: { keys: ["z"], label: "Undo or retry the last Status change" },
  filter: { keys: ["f"], label: "Filter Issues" },
  search: { keys: ["/"], label: "Search Issues by title or key" },
  toggleLayout: { keys: ["v"], label: "Switch between List and Board" },
  close: { keys: ["Esc"], label: "Close the panel or menu" },
  send: { keys: ["mod", "Enter"], label: "Send a Comment or create the Issue" },
} as const satisfies Record<string, Shortcut>;
