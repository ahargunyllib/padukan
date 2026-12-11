import { Schema } from "effect";

import { Timestamp, Uuidv4 } from "./common";
import { ConnectionId, SourceId } from "./connection";

/** The five fixed buckets every Status maps into. For grouping and filtering only. */
export const StatusCategory = Schema.Literals([
  "backlog",
  "todo",
  "in_progress",
  "done",
  "canceled",
]);

export type StatusCategory = typeof StatusCategory.Type;

/** The exact workflow state of an Issue in its Provider, with the Provider's name. */
export const Status = Schema.Struct({
  externalId: Schema.String,
  name: Schema.String,
  category: StatusCategory,
  position: Schema.Finite,
});

export type Status = typeof Status.Type;

/**
 * Who an Issue is assigned to, seen from the Connection's Identity. Padukan
 * keeps no other person's name.
 */
export const Assignee = Schema.Literals(["identity", "someone", "nobody"]);

export type Assignee = typeof Assignee.Type;

/**
 * Who the change-assignee Action can give an Issue to: the Connection's
 * Identity, or nobody. Padukan knows no one else.
 */
export const AssignTo = Schema.Literals(["identity", "nobody"]);

export type AssignTo = typeof AssignTo.Type;

export const IssueId = Uuidv4.pipe(Schema.brand("IssueId"));

export type IssueId = typeof IssueId.Type;

/**
 * An Issue hidden from its Views until `until`, or with no `until` until it
 * changes (ADR 0013). Someone else's change ends either early.
 */
export const Snooze = Schema.Struct({
  until: Schema.OptionFromNullOr(Timestamp),
});

export type Snooze = typeof Snooze.Type;

/** An Issue's sub-issues: how many are closed, of how many (ADR 0018). */
export const SubIssueProgress = Schema.Struct({
  closed: Schema.Finite,
  total: Schema.Finite,
});

export type SubIssueProgress = typeof SubIssueProgress.Type;

/** Padukan's copy of one Issue. The Provider owns the truth. */
export const Issue = Schema.Struct({
  id: IssueId,
  connectionId: ConnectionId,
  sourceId: SourceId,
  sourceName: Schema.String,
  key: Schema.String,
  title: Schema.String,
  /** Its page in the Provider. A Native Issue has none. */
  url: Schema.OptionFromNullOr(Schema.String),
  status: Status,
  assignee: Assignee,
  priority: Schema.OptionFromNullOr(Schema.Finite),
  dueOn: Schema.OptionFromNullOr(Schema.String),
  updatedAt: Timestamp,
  /**
   * Someone else changed its Status, its assignee or its Comments since the
   * User last read it. Padukan's own data, never written to a Provider.
   */
  unread: Schema.Boolean,
  /** Its Snooze while one is active. Padukan's own data, like `unread`. */
  snooze: Schema.OptionFromNullOr(Snooze),
  /**
   * When its Status last changed, while it is stale: Todo or In Progress
   * with the same Status for 14 days (ADR 0016). Padukan's own data.
   */
  staleSince: Schema.OptionFromNullOr(Timestamp),
  /**
   * Unread because an agent changed it through MCP: its Status, its
   * assignee or a Comment (ADR 0017). Reading it clears this with `unread`.
   */
  changedByAgent: Schema.Boolean,
  /**
   * How many open Issues block it, read-only from the Provider (ADR 0018).
   * Native Issues have no relations, so it stays 0.
   */
  blockedBy: Schema.Finite,
  /** Its sub-issues' progress, when it has sub-issues (ADR 0018). */
  subIssues: Schema.OptionFromNullOr(SubIssueProgress),
});

export type Issue = typeof Issue.Type;

/** The most Issues one change of read state or Snooze takes: a View's Selection. */
export const BATCH_LIMIT = 50;

/** The Issues `u`, `b` or `⇧B` acts on. */
export const IssueIdBatch = Schema.Array(IssueId).pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(BATCH_LIMIT))
);

export const Comment = Schema.Struct({
  externalId: Schema.String,
  body: Schema.String,
  authorName: Schema.String,
  createdAt: Timestamp,
});

export type Comment = typeof Comment.Type;

/** What the detail panel shows. Fetched live, never stored. */
export const IssueDetail = Schema.Struct({
  description: Schema.OptionFromNullOr(Schema.String),
  comments: Schema.Array(Comment),
});

export type IssueDetail = typeof IssueDetail.Type;

export class IssueNotFound extends Schema.TaggedError<IssueNotFound>()(
  "IssueNotFound",
  {},
  { httpApiStatus: 404 }
) {}

/** A new Issue's title: what the Provider shows in its list. */
export const IssueTitle = Schema.Trimmed.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(255))
);

/** A Comment's text, as typed. Markdown in Providers that render it. */
export const CommentBody = Schema.Trimmed.pipe(
  Schema.check(Schema.isNonEmpty(), Schema.isMaxLength(10_000))
);
