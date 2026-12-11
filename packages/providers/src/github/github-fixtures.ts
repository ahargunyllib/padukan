/**
 * Two GitHub App installations in GitHub's own shapes, for `GitHubFake`: a
 * personal account and an organization. Field names and values follow the
 * REST and GraphQL APIs (checked 2026-12-11), so the real `GitHub` decoder
 * reads them unchanged.
 */

export interface FixtureUser {
  readonly id: number;
  readonly nodeId: string;
  readonly login: string;
  readonly name: string | null;
}

export interface FixtureComment {
  readonly id: number;
  readonly body: string;
  readonly createdAt: string;
  readonly authorLogin: string;
}

export interface FixtureIssue {
  readonly id: number;
  readonly nodeId: string;
  readonly number: number;
  readonly repositoryId: number;
  readonly title: string;
  readonly body: string | null;
  readonly state: "open" | "closed";
  readonly stateReason:
    | "completed"
    | "not_planned"
    | "duplicate"
    | "reopened"
    | null;
  readonly assigneeIds: readonly number[];
  readonly updatedAt: string;
  readonly comments: readonly FixtureComment[];
  /** GitHub lists pull requests next to Issues in `GET /issues`. */
  readonly pullRequest?: true;
  /** Its sub-issues: how many are closed, of how many. None when absent. */
  readonly subIssues?: { readonly total: number; readonly completed: number };
  /** How many open Issues block it. 0 when absent. */
  readonly blockedBy?: number;
}

export interface FixtureRepository {
  readonly id: number;
  readonly nodeId: string;
  readonly name: string;
}

export interface FixtureInstallation {
  readonly id: number;
  readonly account: {
    readonly id: number;
    readonly nodeId: string;
    readonly login: string;
    readonly type: "User" | "Organization";
  };
  readonly repositories: readonly FixtureRepository[];
}

export const viewer: FixtureUser = {
  id: 5_810_001,
  nodeId: "U_kgDOAFigcQ",
  login: "sam-rivera",
  name: "Sam Rivera",
};

export const others: readonly FixtureUser[] = [
  { id: 5_810_002, nodeId: "U_kgDOAFigcg", login: "ade-putri", name: null },
  {
    id: 5_810_003,
    nodeId: "U_kgDOAFigcw",
    login: "jonas-berg",
    name: "Jonas Berg",
  },
];

export const installations: readonly FixtureInstallation[] = [
  {
    id: 61_000_001,
    account: {
      id: viewer.id,
      nodeId: viewer.nodeId,
      login: viewer.login,
      type: "User",
    },
    repositories: [
      { id: 830_000_101, nodeId: "R_kgDOMHaZ5Q", name: "dotfiles" },
      { id: 830_000_102, nodeId: "R_kgDOMHaZ5g", name: "trail-log" },
    ],
  },
  {
    id: 61_000_002,
    account: {
      id: 9_100_001,
      nodeId: "O_kgDOAIrc4Q",
      login: "northwind-labs",
      type: "Organization",
    },
    repositories: [
      { id: 830_000_201, nodeId: "R_kgDOMHaa5Q", name: "storefront" },
      { id: 830_000_202, nodeId: "R_kgDOMHaa5g", name: "design-system" },
    ],
  },
];

const comment = (
  id: number,
  authorLogin: string,
  createdAt: string,
  body: string
): FixtureComment => ({ id, body, createdAt, authorLogin });

export const issues: readonly FixtureIssue[] = [
  // sam-rivera/dotfiles
  {
    id: 2_700_000_001,
    nodeId: "I_kwDOMHaZ5c6Abc01",
    number: 4,
    repositoryId: 830_000_101,
    title: "Move the shell aliases into their own file",
    body: "`aliases.zsh` keeps growing. Split it by tool.",
    state: "open",
    stateReason: null,
    assigneeIds: [viewer.id],
    updatedAt: "2026-12-07T09:00:00Z",
    comments: [],
    subIssues: { total: 3, completed: 1 },
    blockedBy: 2,
  },
  {
    id: 2_700_000_002,
    nodeId: "I_kwDOMHaZ5c6Abc02",
    number: 6,
    repositoryId: 830_000_101,
    title: "Install script fails on a fresh macOS",
    body: "Homebrew isn't on the `PATH` yet when the script calls it.",
    state: "open",
    stateReason: "reopened",
    assigneeIds: [viewer.id],
    updatedAt: "2026-12-09T18:20:00Z",
    comments: [
      comment(
        3_900_000_001,
        "jonas-berg",
        "2026-12-09T17:00:00Z",
        "Same here on a new laptop."
      ),
    ],
  },
  {
    id: 2_700_000_003,
    nodeId: "I_kwDOMHaZ5c6Abc03",
    number: 2,
    repositoryId: 830_000_101,
    title: "Add a Brewfile",
    body: null,
    state: "closed",
    stateReason: "completed",
    assigneeIds: [viewer.id],
    updatedAt: "2026-11-20T10:00:00Z",
    comments: [],
  },
  // sam-rivera/trail-log
  {
    id: 2_700_000_004,
    nodeId: "I_kwDOMHaZ5c6Abc04",
    number: 11,
    repositoryId: 830_000_102,
    title: "Export a hike as GPX",
    body: "So the route opens in other apps.",
    state: "open",
    stateReason: null,
    assigneeIds: [],
    updatedAt: "2026-12-08T07:30:00Z",
    comments: [],
  },
  // northwind-labs/storefront
  {
    id: 2_700_000_101,
    nodeId: "I_kwDOMHaa5c6Abc01",
    number: 318,
    repositoryId: 830_000_201,
    title: "Checkout button stays disabled after a failed card",
    body: "After a declined card, fixing the number doesn't enable **Pay** again.",
    state: "open",
    stateReason: null,
    assigneeIds: [viewer.id, 5_810_002],
    updatedAt: "2026-12-10T11:45:00Z",
    comments: [
      comment(
        3_900_000_101,
        "ade-putri",
        "2026-12-10T10:00:00Z",
        "The form keeps the error state from the first attempt."
      ),
    ],
  },
  {
    id: 2_700_000_102,
    nodeId: "I_kwDOMHaa5c6Abc02",
    number: 322,
    repositoryId: 830_000_201,
    title: "Lazy-load the product gallery",
    body: null,
    state: "open",
    stateReason: null,
    assigneeIds: [5_810_003],
    updatedAt: "2026-12-09T14:10:00Z",
    comments: [
      comment(
        3_900_000_102,
        "jonas-berg",
        "2026-12-09T14:10:00Z",
        "@sam-rivera which image sizes does the CDN serve?"
      ),
    ],
  },
  {
    id: 2_700_000_103,
    nodeId: "I_kwDOMHaa5c6Abc03",
    number: 325,
    repositoryId: 830_000_201,
    title: "Show delivery dates in the cart",
    body: null,
    state: "open",
    stateReason: null,
    assigneeIds: [],
    updatedAt: "2026-12-10T08:05:00Z",
    comments: [],
  },
  {
    id: 2_700_000_104,
    nodeId: "I_kwDOMHaa5c6Abc04",
    number: 301,
    repositoryId: 830_000_201,
    title: "Support gift cards",
    body: null,
    state: "closed",
    stateReason: "not_planned",
    assigneeIds: [viewer.id],
    updatedAt: "2026-11-30T16:00:00Z",
    comments: [],
  },
  {
    id: 2_700_000_105,
    nodeId: "PR_kwDOMHaa5c6Abc05",
    number: 327,
    repositoryId: 830_000_201,
    title: "Fix the checkout button after a declined card",
    body: null,
    state: "open",
    stateReason: null,
    assigneeIds: [viewer.id],
    updatedAt: "2026-12-10T12:00:00Z",
    comments: [],
    pullRequest: true,
  },
  // northwind-labs/design-system
  {
    id: 2_700_000_201,
    nodeId: "I_kwDOMHab5c6Abc01",
    number: 57,
    repositoryId: 830_000_202,
    title: "Focus ring is hidden on dark buttons",
    body: "Contrast drops below 3:1 on `--surface-strong`.",
    state: "open",
    stateReason: null,
    assigneeIds: [viewer.id],
    updatedAt: "2026-12-06T13:00:00Z",
    comments: [],
  },
];
