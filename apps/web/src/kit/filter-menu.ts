import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

/**
 * One option in a {@link FilterMenu}. `prefix` is quiet text before the
 * label, such as an Issue's key; `hint` is quiet text at the end of the
 * row, such as a Status Category; `kbd` is a shortcut drawn as a keycap, as
 * in the command palette. Typing matches the prefix, label and group.
 */
export const FilterMenuItem = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  prefix: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
  kbd: Schema.optional(Schema.String),
  group: Schema.optional(Schema.String),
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
  FocusedInput: {},
});

export const FilterMenuEvents = UiSchema.TaggedEnum({
  Picked: { value: Schema.String },
  Closed: {},
  /** The typed filter changed, for a parent that looks items up as it does. */
  Filtered: { filter: Schema.String },
});

const FilterInput = Html.ref("FilterMenuInput", "input");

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
    const text =
      `${item.prefix ?? ""} ${item.label} ${item.group ?? ""}`.toLowerCase();

    return words.every((word) => text.includes(word));
  });
};

const optionId = (index: number) => `filter-menu-option-${index}`;

const clamp = (index: number, length: number) =>
  length === 0 ? 0 : Math.min(Math.max(index, 0), length - 1);

/**
 * Keys the input hears. `j`, `k` and the digits move and pick while the
 * filter is empty; once something is typed they are text, so a filter can
 * still contain them.
 */
const inputKeys = (filterIsEmpty: boolean) =>
  HtmlKeyboard.shortcuts(
    [
      { key: "ArrowDown", message: FilterMenuMessage.PressedNext() },
      { key: "ArrowUp", message: FilterMenuMessage.PressedPrevious() },
      { key: "n", ctrl: true, message: FilterMenuMessage.PressedNext() },
      { key: "p", ctrl: true, message: FilterMenuMessage.PressedPrevious() },
      { key: "Enter", message: FilterMenuMessage.PressedPick() },
      { key: "Escape", message: FilterMenuMessage.PressedClose() },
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
 * highlighted and focuses its input. The parent decides what a pick does
 * and when the menu closes.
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

    return $.set({ filter: "", highlighted: Math.max(index, 0) }).run(
      HtmlCommand.focus(FilterInput, () => FilterMenuMessage.FocusedInput())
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
    FocusedInput: ($) => $.model,
  },
  view: (h, model) => {
    const visible = filterItems(h.props.items, model.filter);
    const highlighted = clamp(model.highlighted, visible.length);

    return h.div
      .class("menu")
      .attr("role", "dialog")
      .attr("aria-modal", "true")
      .attr("aria-label", h.props.label)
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
            spellcheck: "false",
            placeholder: h.props.placeholder,
          })
          .value(model.filter)
          .on("input", ({ value }) =>
            FilterMenuMessage.UpdatedFilter({ filter: value })
          )
          .on("keydown", inputKeys(model.filter === ""), {
            preventDefault: true,
          }),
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
