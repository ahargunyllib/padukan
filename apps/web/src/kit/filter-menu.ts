import { StatusCategory } from "@padukan/domain";
import { Predicate, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

/**
 * A picture before an item's label, drawn as the Issue rows draw it: a
 * Status Category's ring, or a priority's bars (`"1"` to `"4"`, or
 * `"none"`). Props are data, so the menu draws it from this.
 */
export const FilterMenuIcon = Schema.TaggedUnion({
  Status: { category: StatusCategory },
  Priority: { priority: Schema.String },
});

export type FilterMenuIcon = typeof FilterMenuIcon.Type;

/**
 * One option in a {@link FilterMenu}. `icon` is a picture before the label,
 * such as a Status's ring; `prefix` is quiet text before the label, such as
 * an Issue's key; `hint` is quiet text at the end of the row, such as a
 * count; `kbd` is a shortcut drawn as a keycap, as in the command palette.
 * Typing matches the prefix, label and group. A `pinned` item shows whatever
 * is typed, because its parent made it from the typed text, such as a date
 * typed into the Snooze menu.
 */
export const FilterMenuItem = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  icon: Schema.optional(FilterMenuIcon),
  prefix: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  kbd: Schema.optional(Schema.String),
  group: Schema.optional(Schema.String),
  pinned: Schema.optional(Schema.Boolean),
});

export type FilterMenuItem = typeof FilterMenuItem.Type;

export const FilterMenuMessage = UiSchema.TaggedEnum({
  UpdatedFilter: { filter: Schema.String },
  PressedNext: {},
  PressedPrevious: {},
  PressedPick: {},
  PressedNumber: { index: Schema.Int },
  PressedClose: {},
  HoveredItem: { index: Schema.Int },
  ClickedItem: { value: Schema.String },
  PressedTab: {},
  MovedFocus: {},
});

export const FilterMenuEvents = UiSchema.TaggedEnum({
  Picked: { value: Schema.String },
  Closed: {},
  /** The typed filter changed, for a parent that looks items up as it does. */
  Filtered: { filter: Schema.String },
});

const FilterInput = Html.ref("FilterMenuInput", "input");

const MenuDialog = Html.ref("FilterMenuDialog", "div");

const onFocus = () => FilterMenuMessage.MovedFocus();

/**
 * Whether the main pointer is a finger. There the software keyboard would
 * cover a short list the user only wants to tap.
 */
const isTouch = () =>
  Predicate.isFunction(globalThis.matchMedia) &&
  globalThis.matchMedia("(pointer: coarse)").matches;

/**
 * The items whose prefix, label or group contains every word of the filter,
 * in their order.
 */
export const filterItems = (
  items: readonly FilterMenuItem[],
  filter: string
): readonly FilterMenuItem[] => {
  const words = filter.toLowerCase().split(/\s+/u).filter(Boolean);

  if (words.length === 0) {
    return items;
  }

  return items.filter((item) => {
    if (item.pinned === true) {
      return true;
    }

    const text =
      `${item.prefix ?? ""} ${item.label} ${item.group ?? ""}`.toLowerCase();

    return words.every((word) => text.includes(word));
  });
};

const optionId = (index: number) => `filter-menu-option-${index}`;

/**
 * An item's icon in a fixed box. Once one item has an icon every item gets
 * the box, so the labels line up. The label names the item, so the icon is
 * hidden from screen readers.
 */
const iconBox = <M>(h: Html.H<M>, icon: FilterMenuIcon | undefined) => {
  const box = h.span.class("menu-icon").attr("aria-hidden", "true");

  if (icon === undefined) {
    return box;
  }

  return FilterMenuIcon.match(icon, {
    // The ring takes its look from the category around it, as in a row.
    Status: ({ category }) =>
      box.attr("data-category", category).children(h.span.class("status-icon")),
    Priority: ({ priority }) =>
      box.children(
        h.span
          .class("priority-icon")
          .attr("data-priority", priority)
          .children(h.span, h.span, h.span)
      ),
  });
};

const clamp = (index: number, length: number) =>
  length === 0 ? 0 : Math.min(Math.max(index, 0), length - 1);

/**
 * Keys the input hears, and the menu itself while it holds focus. `j`, `k`
 * and the digits move and pick while the filter is empty; once something is
 * typed they are text, so a filter can still contain them.
 */
const menuKeys = (filterIsEmpty: boolean) =>
  HtmlKeyboard.shortcuts(
    [
      { key: "ArrowDown", message: FilterMenuMessage.PressedNext() },
      { key: "ArrowUp", message: FilterMenuMessage.PressedPrevious() },
      { key: "n", ctrl: true, message: FilterMenuMessage.PressedNext() },
      { key: "p", ctrl: true, message: FilterMenuMessage.PressedPrevious() },
      { key: "Enter", message: FilterMenuMessage.PressedPick() },
      { key: "Escape", message: FilterMenuMessage.PressedClose() },
      // The menu is modal: `Tab` and `Shift+Tab` stay inside it.
      { key: "Tab", message: FilterMenuMessage.PressedTab() },
      ...(filterIsEmpty
        ? [
            { key: "j", message: FilterMenuMessage.PressedNext() },
            { key: "k", message: FilterMenuMessage.PressedPrevious() },
            ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
              key: String(n),
              message: FilterMenuMessage.PressedNumber({ index: n - 1 }),
            })),
          ]
        : []),
      // The rows run inside the input, so each one opts in to typed keys.
    ].map((row) => ({ ...row, whileTyping: true }))
  );

/**
 * A filterable list: type to filter, `↑`/`↓` or `j`/`k` to move, `Enter` to
 * pick, `Esc` to close, `1`–`9` to pick directly. It opens with `selected`
 * highlighted and focuses its input. On a touch screen it focuses the menu
 * instead, so the software keyboard stays closed until the input is tapped,
 * unless `focusInputOnTouch` asks for typing first. The parent decides what
 * a pick does and when the menu closes.
 */
export const FilterMenu = Html.component({
  name: "FilterMenu",
  props: Schema.Struct({
    label: Schema.String,
    /** Where the menu sits, above its input, such as a palette page's title. */
    crumb: Schema.optional(Schema.String),
    placeholder: Schema.String,
    items: Schema.Array(FilterMenuItem),
    selected: Schema.NullOr(Schema.String),
    /** Values drawn with a check: a menu that toggles several, such as filters. */
    checked: Schema.optional(Schema.Array(Schema.String)),
    emptyText: Schema.String,
    /** Focuses the input on a touch screen too, for a menu used by typing. */
    focusInputOnTouch: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({
    filter: Schema.String,
    highlighted: Schema.Int,
  }),
  message: FilterMenuMessage,
  events: FilterMenuEvents,
}).make({
  init: ($) => {
    const index = $.props.items.findIndex(
      (item) => item.value === $.props.selected
    );

    const model = $.set({ filter: "", highlighted: Math.max(index, 0) });

    return model.run(
      $.props.focusInputOnTouch !== true && isTouch()
        ? HtmlCommand.focus(MenuDialog, onFocus)
        : HtmlCommand.focus(FilterInput, onFocus)
    );
  },
  update: {
    UpdatedFilter: ($, { filter }) =>
      $.evolve({ filter, highlighted: 0 }).emit(
        FilterMenuEvents.Filtered({ filter })
      ),
    PressedNext: ($) => {
      const { length } = filterItems($.props.items, $.model.filter);

      return $.evolve({
        highlighted: (i) => (length === 0 ? 0 : (i + 1) % length),
      });
    },
    PressedPrevious: ($) => {
      const { length } = filterItems($.props.items, $.model.filter);

      return $.evolve({
        highlighted: (i) => (length === 0 ? 0 : (i - 1 + length) % length),
      });
    },
    PressedPick: ($) => {
      const visible = filterItems($.props.items, $.model.filter);
      const item = visible[clamp($.model.highlighted, visible.length)];

      return item === undefined
        ? $.model
        : $.emit(FilterMenuEvents.Picked({ value: item.value }));
    },
    PressedNumber: ($, { index }) => {
      const item = filterItems($.props.items, $.model.filter)[index];

      return item === undefined
        ? $.model
        : $.emit(FilterMenuEvents.Picked({ value: item.value }));
    },
    PressedClose: ($) => $.emit(FilterMenuEvents.Closed()),
    HoveredItem: ($, { index }) => $.evolve({ highlighted: index }),
    ClickedItem: ($, { value }) => $.emit(FilterMenuEvents.Picked({ value })),
    PressedTab: ($) => $.model,
    MovedFocus: ($) => $.model,
  },
  view: (h, model) => {
    const visible = filterItems(h.props.items, model.filter);
    const highlighted = clamp(model.highlighted, visible.length);

    const keys = menuKeys(model.filter === "");
    const hasIcons = h.props.items.some((item) => item.icon !== undefined);

    return h.div
      .ref(MenuDialog)
      .class("menu")
      .attrs({
        role: "dialog",
        "aria-modal": "true",
        "aria-label": h.props.label,
        // Takes focus on a touch screen; the same keys work from here.
        tabindex: "-1",
      })
      .on("keydown", keys, { preventDefault: true })
      .children(
        h.props.crumb === undefined
          ? null
          : h.p.class("menu-crumb").children(
              h.span.children(h.props.crumb),
              // `Backspace` in the empty input goes back.
              h.kbd.attr("aria-hidden", "true").children("⌫")
            ),
        h.input
          .ref(FilterInput)
          .class("menu-input")
          .attrs({
            type: "text",
            role: "combobox",
            "aria-expanded": "true",
            "aria-controls": "filter-menu-list",
            "aria-label": h.props.label,
            "aria-activedescendant":
              visible.length === 0 ? "" : optionId(highlighted),
            autocomplete: "off",
            autocapitalize: "off",
            spellcheck: "false",
            enterkeyhint: "go",
            placeholder: h.props.placeholder,
          })
          .value(model.filter)
          .on("input", ({ value }) =>
            FilterMenuMessage.UpdatedFilter({ filter: value })
          )
          .on("keydown", keys, { preventDefault: true }),
        visible.length === 0
          ? h.p.class("menu-empty").children(h.props.emptyText)
          : h.ul
              .class("menu-list")
              .attrs({
                id: "filter-menu-list",
                role: "listbox",
                "aria-label": h.props.label,
              })
              .children(
                visible.flatMap((item, index) => {
                  const checked = h.props.checked?.includes(item.value);

                  const option = h.li
                    .key(item.value)
                    .class("menu-item")
                    .attrs({
                      id: optionId(index),
                      role: "option",
                      "aria-selected": `${index === highlighted}`,
                      "aria-checked":
                        checked === undefined ? undefined : `${checked}`,
                      "data-current":
                        item.value === h.props.selected ? "" : undefined,
                    })
                    .on("pointermove", FilterMenuMessage.HoveredItem({ index }))
                    .on(
                      "click",
                      FilterMenuMessage.ClickedItem({ value: item.value })
                    )
                    .children(
                      h.span
                        .class("menu-number")
                        .attr("aria-hidden", "true")
                        .children(
                          model.filter === "" && index < 9
                            ? String(index + 1)
                            : ""
                        ),
                      checked === undefined
                        ? null
                        : h.span
                            .class("menu-check")
                            .attr("aria-hidden", "true")
                            .attr("data-checked", checked ? "" : undefined),
                      hasIcons ? iconBox(h, item.icon) : null,
                      item.prefix === undefined
                        ? null
                        : h.span.class("menu-prefix").children(item.prefix),
                      h.span.class("menu-label").children(
                        item.label,
                        // Hidden from the option's name, which stays the
                        // label; the menu opens on the current item.
                        item.value === h.props.selected
                          ? h.span
                              .class("menu-current")
                              .attr("aria-hidden", "true")
                              .children("Current")
                          : null
                      ),
                      item.hint === undefined
                        ? null
                        : h.span.class("menu-hint").children(item.hint),
                      item.kbd === undefined ? null : h.kbd.children(item.kbd)
                    );

                  // A heading starts each group, so a long menu can be scanned.
                  const startsGroup =
                    item.group !== undefined &&
                    item.group !== visible[index - 1]?.group;

                  return startsGroup
                    ? [
                        h.li
                          .key(`group-${item.group}`)
                          .class("menu-group")
                          .attr("role", "presentation")
                          .children(item.group),
                        option,
                      ]
                    : [option];
                })
              )
      );
  },
});
