import type { Connection, Source } from "@padukan/domain";
import { Issue } from "@padukan/domain";
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { CreateIssue } from "#api/create-issue";
import { ListConnections } from "#api/queries/list-connections";
import { ListSources } from "#api/queries/list-sources";
import { providerNames } from "#domain/provider";
import { ModKey, shortcuts } from "#domain/shortcut";
import { Keycaps } from "#kit/keycaps";
import { SelectField } from "#kit/select";
import type { SelectOption } from "#kit/select";
import { AppRoute } from "#routes";

export const CreateIssueMessage = UiSchema.TaggedEnum({
  ChangedSource: { value: Schema.String },
  ToggledSource: { open: Schema.Boolean },
  UpdatedTitle: { value: Schema.String },
  UpdatedDescription: { value: Schema.String },
  PressedSubmit: {},
  PressedClose: {},
  Created: { issue: Issue },
  FailedCreate: {},
  MovedFocus: {},
});

export const CreateIssueEvents = UiSchema.TaggedEnum({
  Created: { issue: Issue, sourceId: Schema.String },
  Closed: {},
});

const Message = CreateIssueMessage;

const TitleInput = Html.ref("CreateIssueTitle", "input");

/** Keys every field hears: `⌘Enter` creates, `Esc` cancels. */
const formKeys = HtmlKeyboard.shortcuts([
  {
    key: "Enter",
    mod: true,
    message: Message.PressedSubmit(),
    whileTyping: true,
  },
  { key: "Escape", message: Message.PressedClose(), whileTyping: true },
]);

const loaded = <A>(result: AsyncResult.AsyncResult<readonly A[], unknown>) =>
  AsyncResult.isSuccess(result) ? result.value : [];

/** The Source the form uses: the one picked, else the last one used, else the first. */
export const chosenSource = (
  sources: readonly Source[],
  picked: string | null,
  last: string | null
): Source | undefined =>
  sources.find((source) => source.id === picked) ??
  sources.find((source) => source.id === last) ??
  sources[0];

const sourceName = (source: Source) =>
  Option.match(source.key, {
    onNone: () => source.name,
    onSome: (key) => `${source.name} (${key})`,
  });

/**
 * Every Source, under its Connection, in the order the Connections were
 * made. The trigger shows the Connection too, as "Work · Engineering (ENG)".
 */
const sourceOptions = (
  sources: readonly Source[],
  connections: readonly Connection[]
): readonly SelectOption[] => {
  const rank = new Map(connections.map((c, index) => [c.id, index]));

  return sources
    .toSorted(
      (x, y) =>
        (rank.get(x.connectionId) ?? rank.size) -
          (rank.get(y.connectionId) ?? rank.size) ||
        x.name.localeCompare(y.name)
    )
    .map((source) => {
      const connection = connections.find((c) => c.id === source.connectionId);

      return connection === undefined
        ? { value: source.id, label: sourceName(source) }
        : {
            value: source.id,
            label: `${connection.label} · ${sourceName(source)}`,
            group: `${connection.label} · ${providerNames[connection.provider]}`,
          };
    });
};

/**
 * Creates an Issue in one Source. It opens on the Source used last, and the
 * new Issue is assigned to the Connection's Identity.
 */
export const CreateIssueDialogNoDeps = Html.component({
  name: "CreateIssueDialog",
  props: Schema.Struct({
    lastSourceId: Schema.NullOr(Schema.String),
    mod: ModKey,
  }),
  model: Schema.Struct({
    sourceId: Schema.NullOr(Schema.String),
    sourceOpen: Schema.Boolean,
    title: Schema.String,
    description: Schema.String,
    creating: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
  }),
  message: CreateIssueMessage,
  events: CreateIssueEvents,
  queries: {
    sources: { query: ListSources, args: () => ({}) },
    connections: { query: ListConnections, args: () => ({}) },
  },
}).make({
  init: ($) =>
    $.set({
      sourceId: null,
      sourceOpen: false,
      title: "",
      description: "",
      creating: false,
      error: null,
    }).run(HtmlCommand.focus(TitleInput, () => Message.MovedFocus())),
  update: {
    ChangedSource: ($, { value }) =>
      $.evolve({ sourceId: value, sourceOpen: false }),
    ToggledSource: ($, { open }) => $.evolve({ sourceOpen: open }),
    UpdatedTitle: ($, { value }) => $.evolve({ title: value }),
    UpdatedDescription: ($, { value }) => $.evolve({ description: value }),
    PressedSubmit: ($) => {
      const source = chosenSource(
        loaded($.queries.sources),
        $.model.sourceId,
        $.props.lastSourceId
      );

      const title = $.model.title.trim();
      const description = $.model.description.trim();

      if ($.model.creating) {
        return $.model;
      }

      if (source === undefined) {
        return $.evolve({ error: "Connect a workspace first." });
      }

      if (title === "") {
        return $.evolve({ error: "Write a title." }).run(
          HtmlCommand.focus(TitleInput, () => Message.MovedFocus())
        );
      }

      return $.evolve({ creating: true, error: null }).run(
        CreateIssue.make({
          payload: {
            sourceId: source.id,
            title,
            description:
              description === "" ? Option.none() : Option.some(description),
          },
        }).pipe(
          Command.match({
            onSuccess: (issue) => Message.Created({ issue }),
            onFailure: () => Message.FailedCreate(),
          })
        )
      );
    },
    PressedClose: ($) => $.emit(CreateIssueEvents.Closed()),
    Created: ($, { issue }) =>
      $.emit(CreateIssueEvents.Created({ issue, sourceId: issue.sourceId })),
    FailedCreate: ($) =>
      $.evolve({
        creating: false,
        error: "Couldn't create the Issue. Your text is kept; try again.",
      }),
    MovedFocus: ($) => $.model,
  },
  view: (h, model) => {
    const sources = loaded(h.queries.sources);
    const connections = loaded(h.queries.connections);
    const source = chosenSource(sources, model.sourceId, h.props.lastSourceId);
    const { creating } = model;

    return h.form
      .class("dialog create-issue")
      .attrs({
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Create Issue",
      })
      .on("submit", Message.PressedSubmit(), { preventDefault: true })
      .on("keydown", formKeys, { preventDefault: true })
      .children(
        h.h2.children("Create Issue"),
        AsyncResult.isSuccess(h.queries.sources) && sources.length === 0
          ? h.p.children(
              "No workspace is connected. ",
              h.a
                .attr("href", AppRoute.Connections.href({}))
                .children("Connect one first.")
            )
          : null,
        h.div.class("field").children(
          SelectField(h, {
            key: "source",
            label: "Where",
            open: model.sourceOpen,
            value: source?.id ?? null,
            options: sourceOptions(sources, connections),
            placeholder: "Pick a Source",
            onOpenChange: (open) => Message.ToggledSource({ open }),
            onPick: (value) => Message.ChangedSource({ value }),
          })
        ),
        h.label.class("field").children(
          h.span.class("field-label").children("Title"),
          h.input
            .ref(TitleInput)
            .class("input")
            .attrs({ type: "text", autocomplete: "off", maxlength: "255" })
            .value(model.title)
            .on("input", ({ value }) => Message.UpdatedTitle({ value }))
        ),
        h.label.class("field").children(
          h.span.class("field-label").children("Description (optional)"),
          h.textarea
            .class("input")
            .attr("placeholder", "Add details, steps or links…")
            .attr("rows", "5")
            .value(model.description)
            .on("input", ({ value }) => Message.UpdatedDescription({ value }))
        ),
        model.error === null
          ? null
          : h.p.class("alert").attr("role", "alert").children(model.error),
        h.div.class("dialog-actions").children(
          h.span
            .class("form-hint")
            .children(
              Keycaps(h, shortcuts.send.keys, h.props.mod),
              " to create"
            ),
          h.button
            .class("button button-quiet")
            .attr("type", "button")
            .on("click", Message.PressedClose())
            .children("Cancel"),
          h.button
            .class("button button-primary")
            .attr("type", "submit")
            .children(creating ? "Creating…" : "Create Issue")
        )
      );
  },
});

export const CreateIssueDialog = CreateIssueDialogNoDeps.pipe(
  Component.provide(ListSources.layer),
  Component.provide(ListConnections.layer),
  Component.provide(CreateIssue.layer)
);
