# v1 syncs by client-driven polling, not webhooks

Amended by [ADR 0019](./0019-push-notifications.md): a Cron Trigger now also syncs in the background, about every 5 minutes per Connection, so Notifications arrive while no tab is open.

The web app asks the Worker to pull one Connection's changes when the window gains focus and every 60 s while it is visible. Reads come from D1. There are no webhooks, Queues, Durable Objects or Cron Triggers in v1. This keeps the Free plan setup to one Worker and one D1 database. It also keeps each request small enough for the 10 ms CPU limit, and avoids per-Provider webhook chores: Jira's 30-day expiry and per-user delivery rules, GitHub not retrying failed deliveries, and Trello's HEAD check. The trade-off is up to about a minute of staleness, and no syncing while no tab is open.

**Revisit when:** users need updates while no tab is open, or polling uses more than half of the Free plan's daily request budget.

## Considered Options

- **Webhooks from day one.** Rejected for v1: they need a public, always-on ingest path per Provider plus a polling fallback anyway, because GitHub doesn't redeliver. They return after v1, with polling kept as the safety net.
- **Cron-driven background sync.** Rejected: the Free plan allows 5 Cron Triggers per account with 10 ms CPU each, and syncing users who aren't looking wastes the daily request and D1 write budget.
