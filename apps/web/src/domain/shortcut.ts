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

/** One key as drawn: `⌥` and `⇧` read Alt and Shift away from a Mac. */
export const keyLabel = (key: string, mod: ModKey): string =>
  mod === "⌘" ? key : key.replace("⌥", "Alt ").replace("⇧", "Shift ");

/** Draws a shortcut's keys, such as `⌘K` or `g i`. */
export const formatKeys = (keys: readonly string[], mod: ModKey): string =>
  keys.includes("mod")
    ? keys
        .map((key) => (key === "mod" ? mod : key))
        .join(mod === "⌘" ? "" : " ")
    : keys.map((key) => keyLabel(key, mod)).join(" ");

/** The shortcut map from docs/keyboard.md, limited to what is built. */
export const shortcuts = {
  palette: { keys: ["mod", "K"], label: "Command palette" },
  help: { keys: ["?"], label: "Shortcut help" },
  create: { keys: ["c"], label: "Create Issue" },
  goToMyIssues: { keys: ["g", "i"], label: "Go to My Issues" },
  goToUnassigned: { keys: ["g", "u"], label: "Go to Unassigned" },
  goToToday: { keys: ["g", "t"], label: "Go to Today" },
  goToSources: {
    keys: ["g", "s"],
    label: "Go to Sources (follow or unfollow)",
  },
  goToConnections: { keys: ["g", "c"], label: "Go to Connections" },
  goToMcp: { keys: ["g", "m"], label: "Go to MCP (Access Tokens)" },
  move: { keys: ["j", "/", "k"], label: "Move focus down or up" },
  moveColumn: {
    keys: ["h", "/", "l"],
    label: "Move focus to the column on the left or right (Board)",
  },
  select: { keys: ["x"], label: "Select or deselect the focused Issue" },
  selectGroup: {
    keys: ["⇧X"],
    label: "Select or deselect every Issue in the focused Issue's group",
  },
  extendSelection: {
    keys: ["⇧J", "/", "⇧K"],
    label: "Select while moving focus down or up",
  },
  clearSelection: { keys: ["Esc"], label: "Clear the selection" },
  detail: { keys: ["Enter"], label: "Open the detail panel" },
  changeStatus: {
    keys: ["s"],
    label: "Change Status of the focused or selected Issues",
  },
  assign: {
    keys: ["a"],
    label: "Assign the focused or selected Issues to me, or unassign them",
  },
  comment: { keys: ["m"], label: "Write a Comment" },
  open: { keys: ["o"], label: "Open in Provider (new tab)" },
  copyLink: { keys: ["mod", "C"], label: "Copy the Issue link" },
  refresh: { keys: ["r"], label: "Refresh the Issue from its Provider" },
  plan: {
    keys: ["t"],
    label:
      "Add the focused or selected Issues to today's Day Plan, or take them out",
  },
  moveUp: { keys: ["⌥↑"], label: "Move the Issue up in the Day Plan (Today)" },
  moveDown: {
    keys: ["⌥↓"],
    label: "Move the Issue down in the Day Plan (Today)",
  },
  carryOver: {
    keys: ["⇧T"],
    label: "Carry over unfinished Issues from the last Day Plan (Today)",
  },
  undo: {
    keys: ["z"],
    label: "Undo or retry the last Status or assignee change",
  },
  filter: { keys: ["f"], label: "Filter Issues" },
  search: { keys: ["/"], label: "Search Issues by title or key" },
  toggleLayout: { keys: ["v"], label: "Switch between List and Board" },
  collapseGroup: {
    keys: ["-"],
    label: "Collapse the focused Issue's group (List)",
  },
  close: { keys: ["Esc"], label: "Close the panel or menu" },
  send: { keys: ["mod", "Enter"], label: "Send a Comment or create the Issue" },
} as const satisfies Record<string, Shortcut>;
