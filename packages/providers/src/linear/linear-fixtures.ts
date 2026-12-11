/**
 * Two Linear workspaces in Linear's own shapes, for `LinearFake`. Field names
 * and values follow the GraphQL API (schema checked 2026-12-11), so the real
 * `Linear` decoder reads them unchanged.
 */

export interface FixtureState {
  readonly id: string;
  readonly name: string;
  readonly type:
    | "triage"
    | "backlog"
    | "unstarted"
    | "started"
    | "completed"
    | "canceled";
  readonly position: number;
}

export interface FixtureTeam {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly states: readonly FixtureState[];
}

export interface FixtureComment {
  readonly id: string;
  readonly body: string;
  readonly createdAt: string;
  /** A `viewer` or `others` id. */
  readonly userId: string;
}

export interface FixtureIssue {
  readonly id: string;
  readonly number: number;
  readonly teamId: string;
  readonly title: string;
  readonly description: string | null;
  readonly stateId: string;
  readonly assigneeId: string | null;
  readonly priority: number;
  readonly dueDate: string | null;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly comments: readonly FixtureComment[];
  /** Its parent's id, when it is a sub-issue. */
  readonly parentId?: string;
  /** The ids of the Issues that block it: a `blocks` relation each. */
  readonly blockedBy?: readonly string[];
}

/** A notification the viewer got, such as a mention in an Issue. */
export interface FixtureNotification {
  readonly id: string;
  /** Linear's own type name, such as `issueMention` or `issueCommentMention`. */
  readonly type: string;
  readonly issueId: string;
  readonly createdAt: string;
}

export interface FixtureUser {
  readonly id: string;
  readonly name: string;
}

export interface FixtureWorkspace {
  readonly organization: {
    readonly id: string;
    readonly name: string;
    readonly urlKey: string;
  };
  readonly viewer: FixtureUser;
  readonly others: readonly FixtureUser[];
  readonly teams: readonly FixtureTeam[];
  readonly issues: readonly FixtureIssue[];
  readonly notifications: readonly FixtureNotification[];
}

const states = (prefix: string): readonly FixtureState[] => [
  { id: `${prefix}-triage`, name: "Triage", type: "triage", position: 0 },
  { id: `${prefix}-backlog`, name: "Backlog", type: "backlog", position: 1 },
  { id: `${prefix}-todo`, name: "Todo", type: "unstarted", position: 2 },
  {
    id: `${prefix}-progress`,
    name: "In Progress",
    type: "started",
    position: 3,
  },
  {
    id: `${prefix}-review`,
    name: "In Review",
    type: "started",
    position: 4,
  },
  { id: `${prefix}-done`, name: "Done", type: "completed", position: 5 },
  {
    id: `${prefix}-canceled`,
    name: "Canceled",
    type: "canceled",
    position: 6,
  },
];

const northwind: FixtureWorkspace = {
  organization: {
    id: "0f1d6a2e-7c41-4b8e-9a51-2d1f00000001",
    name: "Northwind",
    urlKey: "northwind",
  },
  // Jonas mentions Sam in his flaky-test Issue's description (ENG-170).
  notifications: [
    {
      id: "0071f000-0000-4000-8000-000000000101",
      type: "issueMention",
      issueId: "155e0000-0000-4000-8000-000000000106",
      createdAt: "2026-12-09T07:00:00.000Z",
    },
    {
      id: "0071f000-0000-4000-8000-000000000102",
      type: "issueAssignedToYou",
      issueId: "155e0000-0000-4000-8000-000000000102",
      createdAt: "2026-12-09T09:40:00.000Z",
    },
  ],
  viewer: { id: "a1e1c0de-0000-4000-8000-000000000001", name: "Sam Rivera" },
  others: [
    { id: "a1e1c0de-0000-4000-8000-000000000002", name: "Ade Putri" },
    { id: "a1e1c0de-0000-4000-8000-000000000003", name: "Jonas Berg" },
  ],
  teams: [
    {
      id: "7ea70000-0000-4000-8000-000000000001",
      key: "ENG",
      name: "Engineering",
      states: states("nw-eng"),
    },
    {
      id: "7ea70000-0000-4000-8000-000000000002",
      key: "OPS",
      name: "Operations",
      states: states("nw-ops"),
    },
  ],
  issues: [
    {
      id: "155e0000-0000-4000-8000-000000000101",
      number: 142,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Retry webhook deliveries that time out",
      description:
        "Deliveries that take longer than 10 s are dropped. Retry them with backoff, up to three times.",
      stateId: "nw-eng-progress",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 2,
      dueDate: "2026-12-18",
      updatedAt: "2026-12-09T08:12:00.000Z",
      archivedAt: null,
      comments: [
        {
          id: "c0000000-0000-4000-8000-000000000101",
          body: "The timeout is set in the queue consumer, not the client.",
          createdAt: "2026-12-08T10:00:00.000Z",
          userId: "a1e1c0de-0000-4000-8000-000000000002",
        },
        {
          id: "c0000000-0000-4000-8000-000000000102",
          body: "Good catch. I'll move it there.",
          createdAt: "2026-12-08T11:30:00.000Z",
          userId: "a1e1c0de-0000-4000-8000-000000000001",
        },
      ],
    },
    {
      id: "155e0000-0000-4000-8000-000000000102",
      number: 151,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Show the sync time on the settings page",
      description: null,
      stateId: "nw-eng-review",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 3,
      dueDate: null,
      updatedAt: "2026-12-09T09:40:00.000Z",
      archivedAt: null,
      comments: [],
      parentId: "155e0000-0000-4000-8000-000000000104",
    },
    {
      id: "155e0000-0000-4000-8000-000000000103",
      number: 158,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Upgrade the image resizer to the new runtime",
      description: "The old runtime stops getting security fixes in March.",
      stateId: "nw-eng-todo",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 1,
      dueDate: "2026-12-15",
      updatedAt: "2026-12-08T15:05:00.000Z",
      archivedAt: null,
      comments: [],
      parentId: "155e0000-0000-4000-8000-000000000104",
      blockedBy: ["155e0000-0000-4000-8000-000000000102"],
    },
    {
      id: "155e0000-0000-4000-8000-000000000104",
      number: 163,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Write a runbook for rotating the signing keys",
      description: null,
      stateId: "nw-eng-backlog",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 0,
      dueDate: null,
      updatedAt: "2026-12-05T12:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000105",
      number: 120,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Remove the legacy export endpoint",
      description: null,
      stateId: "nw-eng-done",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 4,
      dueDate: null,
      updatedAt: "2026-11-28T10:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000106",
      number: 170,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Flaky test in the billing suite",
      description: null,
      stateId: "nw-eng-todo",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000003",
      priority: 3,
      dueDate: null,
      updatedAt: "2026-12-09T07:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000107",
      number: 171,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Search ignores accents in customer names",
      description: "Searching for “Jose” misses “José”.",
      stateId: "nw-eng-triage",
      assigneeId: null,
      priority: 3,
      dueDate: null,
      updatedAt: "2026-12-09T11:20:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000108",
      number: 172,
      teamId: "7ea70000-0000-4000-8000-000000000001",
      title: "Export invoices as CSV",
      description: null,
      stateId: "nw-eng-backlog",
      assigneeId: null,
      priority: 0,
      dueDate: null,
      updatedAt: "2026-12-06T14:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000201",
      number: 31,
      teamId: "7ea70000-0000-4000-8000-000000000002",
      title: "Renew the TLS certificate for the status page",
      description: "It expires on 2026-12-20.",
      stateId: "nw-ops-triage",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 2,
      dueDate: "2026-12-19",
      updatedAt: "2026-12-09T06:30:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000202",
      number: 28,
      teamId: "7ea70000-0000-4000-8000-000000000002",
      title: "Move backups to the new bucket",
      description: null,
      stateId: "nw-ops-canceled",
      assigneeId: "a1e1c0de-0000-4000-8000-000000000001",
      priority: 0,
      dueDate: null,
      updatedAt: "2026-11-30T09:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
  ],
};

const sideQuest: FixtureWorkspace = {
  organization: {
    id: "0f1d6a2e-7c41-4b8e-9a51-2d1f00000002",
    name: "Side Quest",
    urlKey: "side-quest",
  },
  notifications: [],
  viewer: { id: "b2e2c0de-0000-4000-8000-000000000001", name: "Sam Rivera" },
  others: [{ id: "b2e2c0de-0000-4000-8000-000000000002", name: "Mia Chen" }],
  teams: [
    {
      id: "7ea70000-0000-4000-8000-000000000003",
      key: "SQ",
      name: "Side Quest",
      states: states("sq"),
    },
  ],
  issues: [
    {
      id: "155e0000-0000-4000-8000-000000000301",
      number: 12,
      teamId: "7ea70000-0000-4000-8000-000000000003",
      title: "Sketch the onboarding screens",
      description: "Three screens: welcome, connect, done.",
      stateId: "sq-progress",
      assigneeId: "b2e2c0de-0000-4000-8000-000000000001",
      priority: 2,
      dueDate: null,
      updatedAt: "2026-12-09T10:15:00.000Z",
      archivedAt: null,
      comments: [
        {
          id: "c0000000-0000-4000-8000-000000000301",
          body: "Can we skip the done screen?",
          createdAt: "2026-12-09T10:20:00.000Z",
          userId: "b2e2c0de-0000-4000-8000-000000000002",
        },
      ],
    },
    {
      id: "155e0000-0000-4000-8000-000000000302",
      number: 14,
      teamId: "7ea70000-0000-4000-8000-000000000003",
      title: "Pick a name for the newsletter",
      description: null,
      stateId: "sq-todo",
      assigneeId: "b2e2c0de-0000-4000-8000-000000000001",
      priority: 4,
      dueDate: "2026-12-12",
      updatedAt: "2026-12-07T18:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
    {
      id: "155e0000-0000-4000-8000-000000000303",
      number: 9,
      teamId: "7ea70000-0000-4000-8000-000000000003",
      title: "Collect feedback from the first five testers",
      description: null,
      stateId: "sq-backlog",
      assigneeId: "b2e2c0de-0000-4000-8000-000000000001",
      priority: 0,
      dueDate: null,
      updatedAt: "2026-12-01T08:00:00.000Z",
      archivedAt: null,
      comments: [],
    },
  ],
};

export const workspaces: readonly FixtureWorkspace[] = [northwind, sideQuest];
