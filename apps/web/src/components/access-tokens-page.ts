import type { AccessToken } from "@padukan/domain";
import { AccessTokenId, AccessTokenName } from "@padukan/domain";
import { DateTime, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html";

import { CreateAccessToken } from "#api/create-access-token";
import { ListAccessTokens } from "#api/queries/list-access-tokens";
import { RevokeAccessToken } from "#api/revoke-access-token";
import { CopyText } from "#domain/browser";

const NameInput = Html.ref("AccessTokenNameInput", "input");
const CopyButton = Html.ref("AccessTokenCopyButton", "button");

/** Each row's Revoke button: `RevokeButton.at(id)`. */
const RevokeButton = Html.ref("AccessTokenRevokeButton", "button");

const CancelRevokeButton = Html.ref("AccessTokenCancelRevoke", "button");

const NAME_INPUT_ID = "access-token-name";
const NAME_ERROR_ID = "access-token-name-error";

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
  FailedRevoke: { id: AccessTokenId },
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
    /** Why the typed name can't be used. Shown under the name field. */
    nameError: Schema.NullOr(Schema.String),
    /** The token whose Revoke is waiting for a yes. */
    confirming: Schema.NullOr(AccessTokenId),
    /** The token being revoked now. */
    revoking: Schema.NullOr(AccessTokenId),
    /** A success to confirm, such as a copy. */
    notice: Schema.NullOr(Schema.String),
    /** A failure, such as a revoke that didn't go through. */
    alert: Schema.NullOr(Schema.String),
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
    nameError: null,
    confirming: null,
    revoking: null,
    notice: null,
    alert: null,
  }),
  update: {
    UpdatedDraft: ($, { draft }) => $.evolve({ draft, nameError: null }),
    SubmittedCreate: ($) => {
      if ($.model.creating) {
        return $.model;
      }

      const name = decodeName($.model.draft);

      if (Option.isNone(name)) {
        return $.evolve({
          nameError: "A name needs 1 to 40 characters.",
        }).run(HtmlCommand.focus(NameInput, () => Message.MovedFocus()));
      }

      return $.evolve({
        creating: true,
        nameError: null,
        notice: null,
        alert: null,
      }).run(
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
        alert: "Creating the token failed. Try again.",
      }),
    ClickedCopy: ($, { text }) =>
      $.run(
        CopyText.make({ text }).pipe(
          Command.map((ok) => Message.Copied({ ok }))
        )
      ),
    Copied: ($, { ok }) =>
      ok
        ? $.evolve({ notice: "Copied.", alert: null })
        : $.evolve({
            notice: null,
            alert: "Couldn’t copy. Select the text and copy it yourself.",
          }),
    ClickedDone: ($) =>
      $.evolve({ created: null, notice: null, alert: null }).run(
        HtmlCommand.focus(NameInput, () => Message.MovedFocus())
      ),
    // The confirm takes the Revoke button's place, so focus moves into it.
    ClickedRevoke: ($, { id }) =>
      $.model.revoking === null
        ? $.evolve({ confirming: id, notice: null, alert: null }).run(
            HtmlCommand.focus(CancelRevokeButton, () => Message.MovedFocus())
          )
        : $.model,
    ConfirmedRevoke: ($) => {
      const id = $.model.confirming;

      const token = AsyncResult.isSuccess($.queries.tokens)
        ? $.queries.tokens.value.find((t) => t.id === id)
        : undefined;

      if ($.model.revoking !== null) {
        return $.model;
      }

      if (id === null || token === undefined) {
        return $.evolve({ confirming: null });
      }

      return $.evolve({ revoking: id }).run(
        RevokeAccessToken.make({ params: { id } }).pipe(
          Command.match({
            onSuccess: () => Message.Revoked({ name: token.name }),
            onFailure: () => Message.FailedRevoke({ id }),
          })
        )
      );
    },
    PressedCancel: ($) => {
      const id = $.model.confirming;

      return id === null || $.model.revoking !== null
        ? $.model
        : $.evolve({ confirming: null }).run(
            HtmlCommand.focus(RevokeButton.at(id), () => Message.MovedFocus())
          );
    },
    // The row is gone, so focus goes to the name field to make another.
    Revoked: ($, { name }) =>
      $.evolve({
        confirming: null,
        revoking: null,
        notice: `Revoked ${name}. Clients using it are signed out.`,
      }).run(HtmlCommand.focus(NameInput, () => Message.MovedFocus())),
    FailedRevoke: ($, { id }) =>
      $.evolve({
        confirming: null,
        revoking: null,
        alert: "Revoking failed. Try again.",
      }).run(
        HtmlCommand.focus(RevokeButton.at(id), () => Message.MovedFocus())
      ),
    MovedFocus: ($) => $.model,
  },
  head: () => [Head.title("MCP")],
  view: (h, model) => {
    const revoking = model.revoking !== null;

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
                  h.div.class("confirm-actions").children(
                    // aria-disabled, not disabled: a disabled button drops
                    // focus to the page while the revoke runs.
                    h.button
                      .ref(CancelRevokeButton)
                      .class("button button-quiet")
                      .attrs({
                        type: "button",
                        "aria-disabled": revoking ? "true" : undefined,
                      })
                      .on("click", Message.PressedCancel())
                      .children("Cancel"),
                    h.button
                      .class("button button-danger")
                      .attrs({
                        type: "button",
                        "aria-busy": revoking ? "true" : undefined,
                        "aria-disabled": revoking ? "true" : undefined,
                      })
                      .on("click", Message.ConfirmedRevoke())
                      .children(revoking ? "Revoking…" : "Revoke")
                  )
                )
            : h.button
                .ref(RevokeButton.at(token.id))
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
                  `${model.created.name} is ready. Copy it now: Padukan can’t show it again.`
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
        // The live regions stay mounted; only what is in them changes.
        h.div
          .class("live-region")
          .attr("role", "status")
          .children(
            model.notice === null
              ? null
              : h.p.class("notice").children(model.notice)
          ),
        h.div
          .class("live-region")
          .attr("role", "alert")
          .children(
            model.alert === null
              ? null
              : h.p.class("alert").children(model.alert)
          ),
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
            h.div.class("code-copy").children(
              h.pre.class("code").children(h.code.children(mcpUrl())),
              h.button
                .class("button")
                .attrs({ type: "button", "aria-label": "Copy server URL" })
                .on("click", Message.ClickedCopy({ text: mcpUrl() }))
                .children("Copy")
            )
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
            h.div.class("field access-token-field").children(
              h.label
                .class("field-label")
                .attr("for", NAME_INPUT_ID)
                .children("Token name"),
              h.form
                .class("access-token-create")
                .on("submit", Message.SubmittedCreate(), {
                  preventDefault: true,
                })
                .children(
                  h.input
                    .ref(NameInput)
                    .class("input")
                    .attrs({
                      id: NAME_INPUT_ID,
                      type: "text",
                      placeholder: "Such as Claude Code on my laptop",
                      maxlength: "40",
                      autocomplete: "off",
                      enterkeyhint: "done",
                      "data-1p-ignore": "",
                      "aria-invalid":
                        model.nameError === null ? undefined : "true",
                      "aria-describedby":
                        model.nameError === null ? undefined : NAME_ERROR_ID,
                    })
                    .value(model.draft)
                    .on("input", ({ value: draft }) =>
                      Message.UpdatedDraft({ draft })
                    ),
                  // The page's main Action, until a new token takes over.
                  h.button
                    .class(
                      model.created === null
                        ? "button button-primary"
                        : "button"
                    )
                    .attrs({
                      type: "submit",
                      "aria-busy": model.creating ? "true" : undefined,
                    })
                    .children(model.creating ? "Creating…" : "Create token")
                ),
              model.nameError === null
                ? null
                : h.p
                    .class("field-error")
                    .attrs({ id: NAME_ERROR_ID, role: "alert" })
                    .children(model.nameError)
            ),
            created,
            AsyncResult.match(h.queries.tokens, {
              onInitial: () => h.p.class("muted").children("Loading…"),
              onFailure: () =>
                h.p
                  .class("alert")
                  .attr("role", "alert")
                  .children(
                    "Couldn’t load your Access Tokens. Reload to try again."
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
