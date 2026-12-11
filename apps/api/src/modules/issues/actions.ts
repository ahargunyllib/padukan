import type { CreateIssuePayload } from "@padukan/api";
import type {
  AssignTo,
  Comment,
  ConnectionNotFound,
  Issue,
  IssueDetail,
  IssueId,
  IssueNotFound,
  ProviderError,
  SourceNotFound,
  Status,
  UserId,
} from "@padukan/domain";
import type { ProviderConnection, ProviderIssue } from "@padukan/providers";
import { Context, Effect, Layer } from "effect";

import * as TokenService from "../connections/token-service";
import * as Store from "./store";

type ActionError = IssueNotFound | ConnectionNotFound | ProviderError;

/**
 * The Actions on Issues. Each one calls the Provider first and then writes
 * the Issue it returns, so the stored copy never runs ahead of the Provider.
 */
export interface ActionsShape {
  readonly statuses: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
  }) => Effect.Effect<readonly Status[], ActionError>;
  readonly detail: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
  }) => Effect.Effect<IssueDetail, ActionError>;
  /**
   * Reads the Issue from its Provider and stores it, so it is current
   * without waiting for the next sync.
   */
  readonly refresh: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
  }) => Effect.Effect<Issue, ActionError>;
  readonly setStatus: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
    readonly status: Status;
  }) => Effect.Effect<Issue, ActionError>;
  readonly setAssignee: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
    readonly assignee: AssignTo;
  }) => Effect.Effect<Issue, ActionError>;
  readonly addComment: (input: {
    readonly userId: UserId;
    readonly id: IssueId;
    readonly body: string;
  }) => Effect.Effect<Comment, ActionError>;
  readonly create: (input: {
    readonly userId: UserId;
    readonly payload: CreateIssuePayload;
  }) => Effect.Effect<
    Issue,
    SourceNotFound | IssueNotFound | ConnectionNotFound | ProviderError
  >;
}

export class Actions extends Context.Service<Actions, ActionsShape>()(
  "@api/issues/actions"
) {}

export const make = Effect.gen(function* () {
  const store = yield* Store.Store;
  const tokens = yield* TokenService.TokenService;

  /**
   * Stores what the Provider returned and reads it back as an Issue. An
   * Action's own change is seen already, so it leaves read state alone;
   * a refresh reads others' changes like a sync does (ADR 0012).
   */
  const keep = Effect.fnUntraced(function* (
    ref: Store.ExternalRef,
    connection: ProviderConnection,
    issue: ProviderIssue,
    markUnread: boolean
  ) {
    yield* store.upsertChanged({
      connectionId: ref.connectionId,
      identityExternalId: connection.identityExternalId,
      sources: yield* store.sources({ connectionId: ref.connectionId }),
      issues: [issue],
      markUnread,
    });

    return yield* store.byExternalId({
      connectionId: ref.connectionId,
      externalId: issue.externalId,
    });
  });

  return Actions.of({
    statuses: Effect.fn("issues.actions.statuses")(function* ({ userId, id }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens.withFreshToken(
        ref.connectionId,
        ({ provider, connection }) =>
          provider.statusOptions(connection, ref.externalId)
      );
    }),

    detail: Effect.fn("issues.actions.detail")(function* ({ userId, id }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens.withFreshToken(
        ref.connectionId,
        ({ provider, connection }) =>
          provider.detail(connection, ref.externalId)
      );
    }),

    refresh: Effect.fn("issues.actions.refresh")(function* ({ userId, id }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens.withFreshToken(
        ref.connectionId,
        ({ provider, connection }) =>
          provider
            .get(connection, ref.externalId)
            .pipe(Effect.flatMap((issue) => keep(ref, connection, issue, true)))
      );
    }),

    setStatus: Effect.fn("issues.actions.setStatus")(function* ({
      userId,
      id,
      status,
    }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens.withFreshToken(
        ref.connectionId,
        ({ provider, connection }) =>
          provider
            .setStatus(connection, ref.externalId, status.externalId)
            .pipe(
              Effect.flatMap((issue) => keep(ref, connection, issue, false))
            )
      );
    }),

    setAssignee: Effect.fn("issues.actions.setAssignee")(function* ({
      userId,
      id,
      assignee,
    }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens.withFreshToken(
        ref.connectionId,
        ({ provider, connection }) =>
          provider
            .setAssignee(connection, ref.externalId, assignee)
            .pipe(
              Effect.flatMap((issue) => keep(ref, connection, issue, false))
            )
      );
    }),

    addComment: Effect.fn("issues.actions.addComment")(function* ({
      userId,
      id,
      body,
    }) {
      const ref = yield* store.issueRef({ userId, id });

      return yield* tokens
        .withFreshToken(ref.connectionId, ({ provider, connection }) =>
          provider.addComment(connection, ref.externalId, body)
        )
        .pipe(
          Effect.tap((comment) =>
            store.commented({
              connectionId: ref.connectionId,
              externalId: ref.externalId,
              createdAt: comment.createdAt,
            })
          )
        );
    }),

    create: Effect.fn("issues.actions.create")(function* ({ userId, payload }) {
      const source = yield* store.sourceRef({ userId, id: payload.sourceId });

      return yield* tokens.withFreshToken(
        source.connectionId,
        ({ provider, connection }) =>
          provider
            .createIssue(connection, source.externalId, {
              title: payload.title,
              description: payload.description,
            })
            .pipe(
              Effect.flatMap((issue) => keep(source, connection, issue, false))
            )
      );
    }),
  });
});

export const layer = Layer.effect(Actions, make);
