import { Schema } from "effect";

/**
 * The keys of one shortcut, as they are drawn: `["g", "i"]` is pressed one
 * after the other, `["mod", "K"]` together. `mod` is ⌘ on a Mac and Ctrl
 * elsewhere.
 */
export interface Shortcut {
  readonly keys: readonly string[];
  readonly label: string;
  /** Where help and the command palette list it. */
  readonly group: ShortcutGroup;
  /** The one View it works in, such as Today, when it isn't every View. */
  readonly where?: string;
}

/**
 * The groups of keyboard help and of the command palette, in the order both
 * show them.
 */
export const shortcutGroups = [
  "Focused Issue",
  "View",
  "Go to",
  "General",
] as const;

export type ShortcutGroup = (typeof shortcutGroups)[number];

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
  palette: { keys: ["mod", "K"], label: "Command palette", group: "General" },
  help: { keys: ["?"], label: "Keyboard shortcuts", group: "General" },
  create: { keys: ["c"], label: "Create Issue", group: "General" },
  goToMyIssues: { keys: ["g", "i"], label: "Go to My Issues", group: "Go to" },
  goToUnassigned: {
    keys: ["g", "u"],
    label: "Go to Unassigned",
    group: "Go to",
  },
  goToToday: { keys: ["g", "t"], label: "Go to Today", group: "Go to" },
  goToSnoozed: { keys: ["g", "z"], label: "Go to Snoozed", group: "Go to" },
  goToNeedsReply: {
    keys: ["g", "r"],
    label: "Go to Needs reply",
    group: "Go to",
  },
  goToSources: {
    keys: ["g", "s"],
    label: "Go to Sources (follow or unfollow)",
    group: "Go to",
  },
  goToConnections: {
    keys: ["g", "c"],
    label: "Go to Connections",
    group: "Go to",
  },
  goToMcp: {
    keys: ["g", "m"],
    label: "Go to MCP (Access Tokens)",
    group: "Go to",
  },
  goToNotifications: {
    keys: ["g", "n"],
    label: "Go to Notifications",
    group: "Go to",
  },
  move: {
    keys: ["j", "/", "k"],
    label: "Move focus down or up",
    group: "View",
  },
  moveColumn: {
    keys: ["h", "/", "l"],
    label: "Move focus to the column on the left or right",
    group: "View",
    where: "Board",
  },
  select: {
    keys: ["x"],
    label: "Select or deselect the focused Issue",
    group: "Focused Issue",
  },
  selectGroup: {
    keys: ["⇧X"],
    label: "Select or deselect every Issue in the focused Issue's group",
    group: "Focused Issue",
  },
  extendSelection: {
    keys: ["⇧J", "/", "⇧K"],
    label: "Select while moving focus down or up",
    group: "Focused Issue",
  },
  clearSelection: {
    keys: ["Esc"],
    label: "Clear the selection",
    group: "Focused Issue",
  },
  detail: {
    keys: ["Enter"],
    label: "Open the detail panel",
    group: "Focused Issue",
  },
  changeStatus: {
    keys: ["s"],
    label: "Change Status of the focused or selected Issues",
    group: "Focused Issue",
  },
  assign: {
    keys: ["a"],
    label: "Assign the focused or selected Issues to me, or unassign them",
    group: "Focused Issue",
  },
  comment: { keys: ["m"], label: "Write a Comment", group: "Focused Issue" },
  open: {
    keys: ["o"],
    label: "Open in Provider (new tab)",
    group: "Focused Issue",
  },
  copyLink: {
    keys: ["mod", "C"],
    label: "Copy the Issue link",
    group: "Focused Issue",
  },
  refresh: {
    keys: ["r"],
    label: "Refresh the Issue from its Provider",
    group: "Focused Issue",
  },
  markRead: {
    keys: ["u"],
    label: "Mark the focused or selected Issues read, or unread",
    group: "Focused Issue",
  },
  snooze: {
    keys: ["b"],
    label: "Snooze the focused or selected Issues, or unsnooze them",
    group: "Focused Issue",
  },
  remind: {
    keys: ["⇧B"],
    label: "Remind me: plan the focused or selected Issues for a later date",
    group: "Focused Issue",
  },
  plan: {
    keys: ["t"],
    label:
      "Add the focused or selected Issues to today's Day Plan, or take them out",
    group: "Focused Issue",
  },
  moveUp: {
    keys: ["⌥↑"],
    label: "Move the Issue up in the Day Plan",
    group: "Focused Issue",
    where: "Today",
  },
  moveDown: {
    keys: ["⌥↓"],
    label: "Move the Issue down in the Day Plan",
    group: "Focused Issue",
    where: "Today",
  },
  undo: {
    keys: ["z"],
    label: "Undo or retry the last Status or assignee change",
    group: "Focused Issue",
  },
  carryOver: {
    keys: ["⇧T"],
    label: "Carry over unfinished Issues from the last Day Plan",
    group: "View",
    where: "Today",
  },
  wrapUp: {
    keys: ["⇧W"],
    label:
      "Wrap up the day: review today's Day Plan, move what's left to tomorrow",
    group: "View",
    where: "Today",
  },
  planDue: {
    keys: ["⇧D"],
    label: "Plan every Issue due today or overdue",
    group: "View",
    where: "Today",
  },
  filter: { keys: ["f"], label: "Filter Issues", group: "View" },
  search: {
    keys: ["/"],
    label: "Search Issues by title or key",
    group: "View",
  },
  toggleLayout: {
    keys: ["v"],
    label: "Switch between List and Board",
    group: "View",
  },
  collapseGroup: {
    keys: ["-"],
    label: "Collapse the focused Issue's group",
    group: "View",
    where: "List",
  },
  close: { keys: ["Esc"], label: "Close the panel or menu", group: "General" },
  send: {
    keys: ["mod", "Enter"],
    label: "Send a Comment or create the Issue",
    group: "General",
  },
} as const satisfies Record<string, Shortcut>;
