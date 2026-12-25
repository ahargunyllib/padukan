import {
  CreateIssuePayload,
  IssueView,
  MarkReadPayload,
  SyncResult,
} from "@padukan/api";
import type { User, UserId } from "@padukan/domain";
import {
  AssignTo,
  CommentBody,
  Comment,
  Connection,
  ConnectionId,
  ConnectionNotFound,
  DayPlan,
  DayPlanFull,
  Issue,
  IssueDetail,
  IssueId,
  IssueIdBatch,
  IssueNotFound,
  PlanDate,
  ProviderError,
  Source,
  SourceId,
  SourceNotFound,
  Status,
  Timestamp,
} from "@padukan/domain";
import { Context, Effect, Option, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";

import * as ConnectionStore from "../connections/store";
import * as DayPlanStore from "../day-plans/store";
import * as Actions from "../issues/actions";
import * as IssueStore from "../issues/store";
import * as Sync from "../issues/sync";

/** The User an MCP request acts as, from its Access Token. */
export class McpUser extends Context.Service<
  McpUser,
  { readonly user: User }
>()("@api/mcp/McpUser") {}

/** No Status of the Issue matches the one asked for. */
export class StatusNotFound extends Schema.TaggedError<StatusNotFound>()(
  "StatusNotFound",
  { available: Schema.Array(Schema.String) }
) {
  override get message(): string {
    return `No such Status. This Issue's Statuses are: ${this.available.join(", ")}.`;
  }
}

const issueId = IssueId.annotate({
  description:
    "The Issue's Padukan id (a UUID), from list_issues or get_day_plan. Not its key, such as ENG-142.",
});

const planDate = PlanDate.annotate({
  description:
    "The Day Plan's date as YYYY-MM-DD, in the User's timezone. Padukan never guesses the timezone, so ask the User or use their local date.",
});

const IssueActionError = Schema.Union([
  IssueNotFound,
  ConnectionNotFound,
  ProviderError,
]);

const ListConnections = Tool.make("list_connections", {
  description:
    "Lists the User's Connections: one per account in a Provider, such as a Linear workspace or a GitHub account, plus the User's own Native tracker (provider 'native'). Each has a label, its Provider, who the User is in it, and when it last synced.",
  success: Schema.Struct({ connections: Schema.Array(Connection) }),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "List Connections")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const SyncConnection = Tool.make("sync_connection", {
  description:
    "Pulls Issues changed in one Connection's Provider into Padukan. Lists read Padukan's copy, which stays fresh only while the web app is open, so sync before listing when it matters. 'skipped' means it synced less than 30 seconds ago. 'more: true' means pages are left: call it again.",
  parameters: Schema.Struct({ connectionId: ConnectionId }),
  success: SyncResult,
  failure: Schema.Union([ConnectionNotFound, ProviderError]),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Sync a Connection")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true);

const ListSources = Tool.make("list_sources", {
  description:
    "Lists every Source: a Linear team, a GitHub repository or the Native 'Personal' list, in one Connection. Create a personal to-do in the Native list. A Followed Source's open Issues show in the Unassigned View. A new Issue is created in a Source.",
  success: Schema.Struct({ sources: Schema.Array(Source) }),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "List Sources")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const ListIssues = Tool.make("list_issues", {
  description:
    "Lists open Issues (not Done or Canceled) across every Connection. With closed: true, the view's Done and Canceled Issues follow the open ones, the 100 most recently updated, as far as Padukan has them: sync reads closed Issues back 90 days. view 'mine': assigned to the User. 'unassigned': in a Followed Source, assigned to nobody. 'source': every open Issue in one Source; give sourceId. 'snoozed': the snoozed Issues, soonest back first; the other views leave them out. 'needsReply': Issues waiting on the User's Comment: someone else wrote the newest Comment on an Issue assigned to the User, or an Issue mentions the User and the User hasn't commented since; newest first. 'unread' means someone else changed its Status, assignee or Comments since the User last read it, or its Snooze date just passed. 'snooze' holds when a snoozed Issue comes back: 'until' is an instant, or null for when it changes. 'staleSince' is set on a Todo or In Progress Issue whose Status hasn't changed for 14 days, and holds when it last changed. 'changedByAgent' means an agent changed it through MCP since the User last read it.",
  parameters: Schema.Struct({
    view: IssueView,
    sourceId: SourceId.pipe(Schema.optionalKey),
    closed: Schema.Boolean.pipe(Schema.optionalKey),
  }),
  success: Schema.Struct({ issues: Schema.Array(Issue) }),
  failure: SourceNotFound,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "List Issues")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const GetIssue = Tool.make("get_issue", {
  description:
    "Reads one Issue with its description and Comments. The description and Comments come live from the Provider.",
  parameters: Schema.Struct({ issueId }),
  success: Schema.Struct({ issue: Issue, detail: IssueDetail }),
  failure: IssueActionError,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Read an Issue")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, true);

const RefreshIssue = Tool.make("refresh_issue", {
  description:
    "Reads one Issue from its Provider now and updates Padukan's copy, without syncing its whole Connection. Use it before acting on an Issue that may have changed. ProviderNotFound means it was deleted or the User can no longer see it.",
  parameters: Schema.Struct({ issueId }),
  success: Schema.Struct({ issue: Issue }),
  failure: IssueActionError,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Refresh an Issue")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true);

const SetRead = Tool.make("set_read", {
  description:
    "Marks Issues read or unread for the User, as `u` does in Padukan. An Issue is unread when someone else changed its Status, assignee or Comments since the User last read it. Padukan's own data: nothing changes in the Provider. Mark Issues read only when the User has seen them, such as after summarizing them for the User.",
  parameters: MarkReadPayload,
  success: Schema.Struct({}),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Mark Issues read or unread")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const issueIdBatch = IssueIdBatch.annotate({
  description: "Padukan ids (UUIDs) of 1 to 50 Issues, from list_issues.",
});

const startOfDate = Timestamp.annotate({
  description:
    "The start of that date in the User's timezone, as ISO 8601, such as 2026-12-14T00:00:00+07:00.",
});

const SnoozeIssues = Tool.make("snooze_issues", {
  description:
    "Snoozes Issues, as `b` does in Padukan: they leave every View but Snoozed and Day Plans until `until`, or with `until` null until they change. Someone else changing their Status, assignee or Comments brings them back early. Padukan's own data: nothing changes in the Provider.",
  parameters: Schema.Struct({
    issueIds: issueIdBatch,
    until: Schema.NullOr(startOfDate),
  }),
  success: Schema.Struct({}),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Snooze Issues")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const UnsnoozeIssues = Tool.make("unsnooze_issues", {
  description:
    "Brings snoozed Issues back to their Views now, as `b` does in the Snoozed View.",
  parameters: Schema.Struct({ issueIds: issueIdBatch }),
  success: Schema.Struct({}),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Unsnooze Issues")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const RemindMe = Tool.make("remind_me", {
  description:
    "Remind me, as `⇧B` does in Padukan: adds Issues to the end of a later date's Day Plan and snoozes them until that date starts. An Issue already in that Day Plan stays where it is.",
  parameters: Schema.Struct({
    issueIds: issueIdBatch,
    date: planDate,
    until: startOfDate,
  }),
  success: DayPlan,
  failure: Schema.Union([IssueNotFound, DayPlanFull]),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Remind me on a date")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const ListStatuses = Tool.make("list_statuses", {
  description:
    "Lists the Statuses an Issue can move to, with the Provider's own names, in workflow order.",
  parameters: Schema.Struct({ issueId }),
  success: Schema.Struct({ statuses: Schema.Array(Status) }),
  failure: IssueActionError,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "List an Issue's Statuses")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, true);

const SetStatus = Tool.make("set_status", {
  description:
    "Changes an Issue's Status in its Provider. Give the Status's name, such as 'In Progress', or its externalId from list_statuses. Padukan then shows the Issue to the User as unread, marked as changed by an agent.",
  parameters: Schema.Struct({
    issueId,
    status: Schema.NonEmptyString.annotate({
      description: "The Status's name or externalId.",
    }),
  }),
  success: Schema.Struct({ issue: Issue }),
  failure: Schema.Union([IssueActionError, StatusNotFound]),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Change Status")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true);

const SetAssignee = Tool.make("set_assignee", {
  description:
    "Assigns an Issue to the User ('identity') or to nobody ('nobody') in its Provider. Padukan can't assign anyone else. On GitHub, assigning keeps the other assignees and 'nobody' removes them all. ProviderForbidden means the Provider didn't let the User change it, such as a GitHub repository they can't push to. Padukan then shows the Issue to the User as unread, marked as changed by an agent.",
  parameters: Schema.Struct({
    issueId,
    assignee: AssignTo.annotate({
      description: "'identity' for the User, 'nobody' to unassign.",
    }),
  }),
  success: Schema.Struct({ issue: Issue }),
  failure: IssueActionError,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Change the assignee")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true);

const AddComment = Tool.make("add_comment", {
  description:
    "Adds a Comment to an Issue in its Provider, as the User. Markdown where the Provider renders it. Padukan then shows the Issue to the User as unread, marked as changed by an agent.",
  parameters: Schema.Struct({ issueId, body: CommentBody }),
  success: Schema.Struct({ comment: Comment }),
  failure: IssueActionError,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Add a Comment")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true);

const CreateIssue = Tool.make("create_issue", {
  description:
    "Creates an Issue in a Source, assigned to the User. Find the Source with list_sources.",
  parameters: CreateIssuePayload,
  success: Schema.Struct({ issue: Issue }),
  failure: Schema.Union([SourceNotFound, IssueActionError]),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Create an Issue")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, true);

const GetDayPlan = Tool.make("get_day_plan", {
  description:
    "Reads the Day Plan of one date: the Issues the User committed to, in order, each with its live Status. 'leftover' holds the unfinished Issues of the last Day Plan before it, and 'due' the open Issues assigned to the User that are due on or before the date and aren't planned, soonest first.",
  parameters: Schema.Struct({ date: planDate }),
  success: DayPlan,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Read a Day Plan")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false);

const AddToDayPlan = Tool.make("add_to_day_plan", {
  description:
    "Adds an Issue to the end of one date's Day Plan. An Issue already in it stays where it is.",
  parameters: Schema.Struct({ date: planDate, issueId }),
  success: DayPlan,
  failure: Schema.Union([IssueNotFound, DayPlanFull]),
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Add to a Day Plan")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

const RemoveFromDayPlan = Tool.make("remove_from_day_plan", {
  description:
    "Takes an Issue out of one date's Day Plan. The Issue itself doesn't change.",
  parameters: Schema.Struct({ date: planDate, issueId }),
  success: DayPlan,
  failure: IssueNotFound,
  dependencies: [McpUser],
})
  .annotate(Tool.Title, "Remove from a Day Plan")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false);

export const PadukanToolkit = Toolkit.make(
  ListConnections,
  SyncConnection,
  ListSources,
  ListIssues,
  GetIssue,
  RefreshIssue,
  SetRead,
  SnoozeIssues,
  UnsnoozeIssues,
  ListStatuses,
  SetStatus,
  SetAssignee,
  AddComment,
  CreateIssue,
  GetDayPlan,
  AddToDayPlan,
  RemoveFromDayPlan,
  RemindMe
);

const currentUserId = McpUser.useSync(({ user }) => user.id);

/** Whether `wanted` names this Status, by externalId or, ignoring case, name. */
const names = (status: Status, wanted: string) =>
  status.externalId === wanted ||
  status.name.toLowerCase() === wanted.trim().toLowerCase();

export const handlers = PadukanToolkit.toLayer(
  Effect.gen(function* () {
    const connections = yield* ConnectionStore.Store;
    const issues = yield* IssueStore.Store;
    const sync = yield* Sync.Sync;
    const actions = yield* Actions.Actions;
    const dayPlans = yield* DayPlanStore.Store;

    /**
     * Marks an Issue an agent changed, for the User to see (ADR 0017), and
     * returns it as the User will see it.
     */
    const agentChanged = (userId: UserId, issue: Issue) =>
      issues
        .markAgentChanged({ userId, id: issue.id })
        .pipe(
          Effect.as({ ...issue, unread: true, changedByAgent: true } as const)
        );

    return PadukanToolkit.of({
      list_connections: Effect.fn("mcp.listConnections")(function* () {
        const userId = yield* currentUserId;

        return { connections: yield* connections.list({ userId }) };
      }),
      sync_connection: Effect.fn("mcp.syncConnection")(function* ({
        connectionId,
      }) {
        const userId = yield* currentUserId;

        return yield* sync.sync({ userId, connectionId });
      }),
      list_sources: Effect.fn("mcp.listSources")(function* () {
        const userId = yield* currentUserId;

        return { sources: yield* issues.listSources({ userId }) };
      }),
      list_issues: Effect.fn("mcp.listIssues")(function* ({
        view,
        sourceId,
        closed,
      }) {
        const userId = yield* currentUserId;

        return {
          issues: yield* issues.list({
            userId,
            view,
            sourceId: Option.fromUndefinedOr(sourceId),
            closed: closed === true,
          }),
        };
      }),
      get_issue: Effect.fn("mcp.getIssue")(function* ({ issueId: id }) {
        const userId = yield* currentUserId;
        const ref = yield* issues.issueRef({ userId, id });

        return {
          issue: yield* issues.byExternalId(ref),
          detail: yield* actions.detail({ userId, id }),
        };
      }),
      refresh_issue: Effect.fn("mcp.refreshIssue")(function* ({ issueId: id }) {
        const userId = yield* currentUserId;

        return { issue: yield* actions.refresh({ userId, id }) };
      }),
      set_read: Effect.fn("mcp.setRead")(function* ({ issueIds, unread }) {
        const userId = yield* currentUserId;

        yield* issues.markRead({ userId, ids: issueIds, unread });

        return {};
      }),
      snooze_issues: Effect.fn("mcp.snoozeIssues")(function* ({
        issueIds: ids,
        until,
      }) {
        const userId = yield* currentUserId;

        yield* issues.snooze({
          userId,
          ids,
          snooze: Option.some({ until: Option.fromNullOr(until) }),
        });

        return {};
      }),
      unsnooze_issues: Effect.fn("mcp.unsnoozeIssues")(function* ({
        issueIds: ids,
      }) {
        const userId = yield* currentUserId;

        yield* issues.snooze({ userId, ids, snooze: Option.none() });

        return {};
      }),
      list_statuses: Effect.fn("mcp.listStatuses")(function* ({ issueId: id }) {
        const userId = yield* currentUserId;

        return { statuses: yield* actions.statuses({ userId, id }) };
      }),
      set_status: Effect.fn("mcp.setStatus")(function* ({
        issueId: id,
        status: wanted,
      }) {
        const userId = yield* currentUserId;
        const statuses = yield* actions.statuses({ userId, id });
        const status = statuses.find((s) => names(s, wanted));

        if (status === undefined) {
          return yield* new StatusNotFound({
            available: statuses.map((s) => s.name),
          });
        }

        const issue = yield* actions.setStatus({ userId, id, status });

        return { issue: yield* agentChanged(userId, issue) };
      }),
      set_assignee: Effect.fn("mcp.setAssignee")(function* ({
        issueId: id,
        assignee,
      }) {
        const userId = yield* currentUserId;

        const issue = yield* actions.setAssignee({ userId, id, assignee });

        return { issue: yield* agentChanged(userId, issue) };
      }),
      add_comment: Effect.fn("mcp.addComment")(function* ({
        issueId: id,
        body,
      }) {
        const userId = yield* currentUserId;

        const comment = yield* actions.addComment({ userId, id, body });
        yield* issues.markAgentChanged({ userId, id });

        return { comment };
      }),
      create_issue: Effect.fn("mcp.createIssue")(function* (payload) {
        const userId = yield* currentUserId;

        return { issue: yield* actions.create({ userId, payload }) };
      }),
      get_day_plan: Effect.fn("mcp.getDayPlan")(function* ({ date }) {
        const userId = yield* currentUserId;

        return yield* dayPlans.get({ userId, date });
      }),
      add_to_day_plan: Effect.fn("mcp.addToDayPlan")(function* ({
        date,
        issueId: id,
      }) {
        const userId = yield* currentUserId;

        return yield* dayPlans.add({ userId, date, issueIds: [id] });
      }),
      remind_me: Effect.fn("mcp.remindMe")(function* ({
        issueIds: ids,
        date,
        until,
      }) {
        const userId = yield* currentUserId;

        return yield* dayPlans.remind({ userId, date, issueIds: ids, until });
      }),
      remove_from_day_plan: Effect.fn("mcp.removeFromDayPlan")(function* ({
        date,
        issueId: id,
      }) {
        const userId = yield* currentUserId;
        const plan = yield* dayPlans.get({ userId, date });

        if (!plan.issueIds.includes(id)) {
          // Same answer as for an Issue that isn't the User's.
          yield* issues.issueRef({ userId, id });

          return plan;
        }

        return yield* dayPlans.set({
          userId,
          date,
          issueIds: plan.issueIds.filter((planned) => planned !== id),
        });
      }),
    });
  })
);
