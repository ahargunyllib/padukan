import type { StatusCategory } from "@padukan/domain";

/** How each Status Category is named on screen. */
export const categoryLabels: Record<StatusCategory, string> = {
  backlog: "Backlog",
  todo: "Todo",
  in_progress: "In Progress",
  done: "Done",
  canceled: "Canceled",
};

/** Categories My Issues shows. Done and Canceled leave the list. */
export const isOpenCategory = (category: StatusCategory): boolean =>
  category === "backlog" || category === "todo" || category === "in_progress";
