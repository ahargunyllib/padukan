import type { AccessToken } from "@padukan/domain";
import { AccessTokenId, AccessTokenName } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { CreateAccessToken } from "#api/create-access-token";
import { ListAccessTokens } from "#api/queries/list-access-tokens";
import { RevokeAccessToken } from "#api/revoke-access-token";
import { CopyText } from "#domain/browser";

const NameInput = Html.ref("AccessTokenNameInput", "input");
const CopyButton = Html.ref("AccessTokenCopyButton", "button");

export const AccessTokensPageMessage = UiSchema.TaggedEnum({
  UpdatedDraft: { draft: Schema.String },
  SubmittedCreate: {},
  Created: { name: Schema.String, secret: Schema.String },
  FailedCreate: {},
  ClickedCopy: { text: Schema.String },
  Copied: { ok: Schema.Boolean },
  ClickedDone: {},
  ClickedRevoke: { id: AccessTokenId },
  ConfirmedRevoke: {},
  PressedCancel: {},
  Revoked: { name: Schema.String },
  FailedRevoke: {},
  MovedFocus: {},
});

const Message = AccessTokensPageMessage;

const cancelKeys = HtmlKeyboard.shortcuts([
  { key: "Escape", message: Message.PressedCancel(), whileTyping: true },
]);

const decodeName = Schema.decodeUnknownOption(AccessTokenName);

/** Where MCP clients connect: the Worker's `/mcp`, on this page's origin. */
const mcpUrl = () =>
  globalThis.location === undefined
    ? "/mcp"
    : new URL("/mcp", globalThis.location.origin).href;

/** The Claude Code command that adds Padukan with this token. */
const claudeCommand = (token: string) =>
  `claude mcp add --transport http padukan ${mcpUrl()} --header "Authorization: Bearer ${token}"`;

const when = (at: DateTime.Utc) =>
  DateTime.formatLocal(at, { dateStyle: "medium", timeStyle: "short" });

const usedText = (token: AccessToken) =>
  Option.match(token.lastUsedAt, {
    onNone: () => "Never used",
    onSome: (at) => `Last used ${when(at)}`,
  });

/**
 * The MCP page: the Access Tokens that let an MCP client, such as Claude
 * Code, read the User's Issues and act on them. A new token's secret shows
 * once, with the command that adds Padukan to Claude Code. Each token has
 * its own Revoke button.
 */
export const AccessTokensPageNoDeps = Html.component({
  name: "AccessTokensPage",
  props: Schema.Struct({}),
  model: Schema.Struct({
    /** The name being typed for a new token. */
    draft: Schema.String,
    creating: Schema.Boolean,
    /** The token just created. Its secret can't be shown again. */
    created: Schema.NullOr(
      Schema.Struct({ name: Schema.String, secret: Schema.String })
    ),
    /** The token whose Revoke is waiting for a yes. */
    confirming: Schema.NullOr(AccessTokenId),
    notice: Schema.NullOr(Schema.String),
  }),
  message: AccessTokensPageMessage,
  queries: {
    tokens: { query: ListAccessTokens, args: () => ({}) },
  },
}).make({
  init: () => ({
    draft: "",
    creating: false,
    created: null,
    confirming: null,
    notice: null,
  }),
  update: {
    UpdatedDraft: ($, { draft }) => $.evolve({ draft }),
    SubmittedCreate: ($) => {
      if ($.model.creating) {
        return $.model;
      }

      const name = decodeName($.model.draft);

      if (Option.isNone(name)) {
        return $.evolve({ notice: "A name needs 1 to 40 characters." });
      }

      return $.evolve({ creating: true, notice: null }).run(
        CreateAccessToken.make({ payload: { name: name.value } }).pipe(
          Command.match({
            onSuccess: ({ accessToken, secret }) =>
              Message.Created({ name: accessToken.name, secret }),
            onFailure: () => Message.FailedCreate(),
          })
        )
      );
    },
    Created: ($, created) =>
      $.evolve({ draft: "", creating: false, created }).run(
        HtmlCommand.focus(CopyButton, () => Message.MovedFocus())
      ),
    FailedCreate: ($) =>
      $.evolve({
        creating: false,
        notice: "Creating the token failed. Try again.",
      }),
    ClickedCopy: ($, { text }) =>
      $.run(
        CopyText.make({ text }).pipe(
          Command.map((ok) => Message.Copied({ ok }))
        )
      ),
    Copied: ($, { ok }) =>
      $.evolve({
        notice: ok
          ? "Copied."
          : "Couldn't copy. Select the text and copy it yourself.",
      }),
    ClickedDone: ($) =>
      $.evolve({ created: null, notice: null }).run(
        HtmlCommand.focus(NameInput, () => Message.MovedFocus())
      ),
    ClickedRevoke: ($, { id }) => $.evolve({ confirming: id, notice: null }),
    ConfirmedRevoke: ($) => {
      const id = $.model.confirming;

      const token = AsyncResult.isSuccess($.queries.tokens)
        ? $.queries.tokens.value.find((t) => t.id === id)
        : undefined;

      if (id === null || token === undefined) {
        return $.evolve({ confirming: null });
      }

      return $.evolve({ confirming: null }).run(
        RevokeAccessToken.make({ params: { id } }).pipe(
          Command.match({
            onSuccess: () => Message.Revoked({ name: token.name }),
            onFailure: () => Message.FailedRevoke(),
          })
        )
      );
    },
    PressedCancel: ($) => $.evolve({ confirming: null }),
    Revoked: ($, { name }) =>
      $.evolve({ notice: `Revoked ${name}. Clients using it are signed out.` }),
    FailedRevoke: ($) => $.evolve({ notice: "Revoking failed. Try again." }),
    MovedFocus: ($) => $.model,
  },
  view: (h, model) => {
    const row = (token: AccessToken) =>
      h.li
        .key(token.id)
        .class("access-token")
        .children(
          h.div
            .class("access-token-main")
            .children(
              h.span.class("access-token-name").children(token.name),
              h.span
                .class("access-token-meta")
                .children(
                  `Created ${when(token.createdAt)} · ${usedText(token)}`
                )
            ),
          model.confirming === token.id
            ? h.div
                .class("confirm access-token-confirm")
                .attrs({
                  role: "group",
                  "aria-label": `Revoke ${token.name}?`,
                })
                .on("keydown", cancelKeys)
                .children(
                  h.p.children(
                    `Revoke ${token.name}? Clients using it stop working.`
                  ),
                  h.div
                    .class("confirm-actions")
                    .children(
                      h.button
                        .class("button button-danger")
                        .attr("type", "button")
                        .on("click", Message.ConfirmedRevoke())
                        .children("Revoke"),
                      h.button
                        .class("button")
                        .attr("type", "button")
                        .on("click", Message.PressedCancel())
                        .children("Cancel")
                    )
                )
            : h.button
                .class("button button-quiet")
                .attrs({
                  type: "button",
                  "aria-label": `Revoke ${token.name}`,
                })
                .on("click", Message.ClickedRevoke({ id: token.id }))
                .children("Revoke")
        );

    const created =
      model.created === null
        ? null
        : h.div
            .class("access-token-secret")
            .attrs({ role: "group", "aria-labelledby": "new-token-title" })
            .children(
              h.p
                .class("access-token-secret-title")
                .attr("id", "new-token-title")
                .children(
                  `${model.created.name} is ready. Copy it now: Padukan can't show it again.`
                ),
              h.pre
                .class("code")
                .attr("aria-label", "Command for Claude Code")
                .children(h.code.children(claudeCommand(model.created.secret))),
              h.div.class("access-token-secret-actions").children(
                h.button
                  .ref(CopyButton)
                  .class("button button-primary")
                  .attr("type", "button")
                  .on(
                    "click",
                    Message.ClickedCopy({
                      text: claudeCommand(model.created.secret),
                    })
                  )
                  .children("Copy command"),
                h.button
                  .class("button")
                  .attr("type", "button")
                  .on(
                    "click",
                    Message.ClickedCopy({ text: model.created.secret })
                  )
                  .children("Copy token only"),
                h.button
                  .class("button button-quiet")
                  .attr("type", "button")
                  .on("click", Message.ClickedDone())
                  .children("Done")
              )
            );

    return h.main
      .class("view view-narrow")
      .attr("aria-labelledby", "view-title")
      .children(
        h.header
          .class("view-header")
          .children(
            h.div
              .class("view-heading")
              .children(
                h.h1
                  .class("view-title")
                  .attr("id", "view-title")
                  .children("MCP")
              )
          ),
        h.p
          .class("view-lede")
          .children(
            "An MCP client, such as Claude Code, can read your Issues and act on them as you: change a Status, comment, create an Issue and plan your day. It signs in with an Access Token."
          ),
        model.notice === null
          ? null
          : h.p.class("notice").attr("role", "status").children(model.notice),
        h.section
          .class("page-section")
          .attr("aria-labelledby", "mcp-server-title")
          .children(
            h.h2
              .class("page-section-title")
              .attr("id", "mcp-server-title")
              .children("Server"),
            h.p
              .class("muted page-section-hint")
              .children(
                "Add this URL to your client as a Streamable HTTP server, with the header Authorization: Bearer and your token. Padukan speaks the stateless MCP revision 2026-07-28."
              ),
            h.pre.class("code").children(h.code.children(mcpUrl()))
          ),
        h.section
          .class("page-section")
          .attr("aria-labelledby", "access-tokens-title")
          .children(
            h.div
              .class("page-section-header")
              .children(
                h.h2
                  .class("page-section-title")
                  .attr("id", "access-tokens-title")
                  .children("Access Tokens")
              ),
            h.form
              .class("access-token-create")
              .on("submit", Message.SubmittedCreate(), { preventDefault: true })
              .children(
                h.input
                  .ref(NameInput)
                  .class("input")
                  .attrs({
                    type: "text",
                    "aria-label": "New token name",
                    placeholder: "Name, such as Claude Code on my laptop",
                    maxlength: "40",
                  })
                  .value(model.draft)
                  .on("input", ({ value: draft }) =>
                    Message.UpdatedDraft({ draft })
                  ),
                h.button
                  .class("button")
                  .attrs({
                    type: "submit",
                    "aria-busy": model.creating ? "true" : undefined,
                  })
                  .children(model.creating ? "Creating…" : "Create token")
              ),
            created,
            AsyncResult.match(h.queries.tokens, {
              onInitial: () => h.p.class("muted").children("Loading…"),
              onFailure: () =>
                h.p
                  .class("alert")
                  .attr("role", "alert")
                  .children(
                    "Couldn't load your Access Tokens. Reload to try again."
                  ),
              onSuccess: ({ value }) =>
                value.length === 0
                  ? h.p.class("muted").children("No Access Tokens yet.")
                  : h.ul
                      .class("access-token-list")
                      .attr("aria-label", "Access Tokens")
                      .children(value.map(row)),
            })
          )
      );
  },
});

export const AccessTokensPage = AccessTokensPageNoDeps.pipe(
  Component.provide(ListAccessTokens.layer),
  Component.provide(CreateAccessToken.layer),
  Component.provide(RevokeAccessToken.layer)
);
