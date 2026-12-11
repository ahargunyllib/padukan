import { Function, Predicate } from "effect";
import type { Html } from "effect/ui/html";
import { Select } from "effect/ui/kit";

/** One choice in a {@link SelectField}. Options with a `group` sit under its heading. */
export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly group?: string | undefined;
}

export interface SelectFieldOptions<M> {
  /** Keys the Select, so two on one page keep their own state. */
  readonly key: string;
  /** Names the trigger. Drawn above it unless `inline`. */
  readonly label: string;
  /** Draws the label inside the trigger, before the value, as a toolbar does. */
  readonly inline?: boolean | undefined;
  readonly open: boolean;
  readonly value: string | null;
  readonly options: readonly SelectOption[];
  readonly placeholder?: string | undefined;
  /** The parent stores whether the popup is open. */
  readonly onOpenChange: (open: boolean) => M;
  readonly onPick: (value: string) => M;
}

interface OptionGroup {
  readonly name: string | undefined;
  readonly options: readonly SelectOption[];
}

/** Runs of options that share a group, in their order. */
const groupsOf = (options: readonly SelectOption[]): readonly OptionGroup[] => {
  const groups: { name: string | undefined; options: SelectOption[] }[] = [];

  for (const option of options) {
    const last = groups.at(-1);

    if (last !== undefined && last.name === option.group) {
      last.options.push(option);
    } else {
      groups.push({ name: option.group, options: [option] });
    }
  }

  return groups;
};

/**
 * A button that opens a list of choices below it, in place of a native
 * `<select>`. It uses the Effect UI kit's `Select`, so the keyboard works as
 * a listbox does: Enter, Space or `↓` opens it, `↑`/`↓` move, typing jumps
 * to a match, Enter picks and `Esc` closes. The popup sits in the browser's
 * top layer, so a dialog or a scrolling column never clips it.
 */
export const SelectField = <M>(h: Html.H<M>, options: SelectFieldOptions<M>) =>
  Select(h, {
    key: options.key,
    props: {
      open: options.open,
      value: options.value,
      items: options.options.map(({ value, label }) => ({ value, label })),
      placeholder: options.placeholder,
      alignItemWithTrigger: false,
      side: "bottom",
      align: "start",
      sideOffset: 4,
    },
    onEmit: {
      RequestedOpen: () => options.onOpenChange(true),
      RequestedClose: () => options.onOpenChange(false),
      Picked: ({ value }) =>
        Predicate.isString(value) ? options.onPick(value) : undefined,
      Settled: Function.constUndefined,
    },
    view: (select) =>
      h.div
        .class("select")
        .attr("data-inline", options.inline === true ? "" : undefined)
        .children(
          options.inline === true
            ? null
            : select.label(h.div).class("field-label").children(options.label),
          select
            .trigger(h.button)
            .class("select-trigger")
            .attr(
              "aria-label",
              options.inline === true ? options.label : undefined
            )
            .children(
              options.inline === true
                ? h.span
                    .class("select-prefix")
                    .attr("aria-hidden", "true")
                    .children(options.label)
                : null,
              select.value(h.span).class("select-value"),
              select
                .icon(h.span)
                .class("select-icon")
                .attr("aria-hidden", "true")
            ),
          select
            .positioner(h.div)
            .class("select-positioner")
            .children(
              select
                .popup(h.div)
                .class("select-popup")
                .children(
                  groupsOf(options.options).flatMap((group, index) => {
                    const items = group.options.map((option) =>
                      select
                        .item({ element: h.div, value: option.value })
                        .class("select-item")
                        .children(
                          select
                            .itemText(h.div)
                            .class("select-item-text")
                            .children(option.label),
                          select
                            .itemIndicator({
                              element: h.span,
                              value: option.value,
                            })
                            ?.class("select-check")
                        )
                    );

                    return group.name === undefined
                      ? items
                      : [
                          select
                            .group({
                              element: h.div.key(`group-${index}`),
                              group: `g${index}`,
                            })
                            .class("select-group")
                            .children(
                              select
                                .groupLabel({
                                  element: h.div,
                                  group: `g${index}`,
                                })
                                .class("select-group-label")
                                .children(group.name),
                              items
                            ),
                        ];
                  })
                )
            )
        ),
  });
