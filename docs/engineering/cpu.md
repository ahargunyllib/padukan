# CPU time per request

The Cloudflare Free plan allows 10 ms of CPU per request ([architecture.md](../architecture.md#cloudflare-free-budget)). This page records what Padukan's Worker actually uses, and how to measure it again.

Measured on 2026-12-11, at commit `a8af083` (M1 sync, My Issues and Actions).

## Results

### Production, warm isolate

30 keep-alive requests from one client to `padukan.ahargunyllib.dev`, read back from Workers Logs (`$workers.cpuTimeMs`).

| Request | n | p50 | p90 | max |
| --- | --- | --- | --- | --- |
| `GET /health` | 32 | 2 ms | 4 ms | 39 ms (cold, see below) |
| `POST /api/connections/:id/sync` without a session (401) | 31 | 2 ms | 4 ms | 6 ms |

The 401 sync runs the router, the session check and the error encoding. An authenticated sync was not measured in production: that needs a signed-in session there, and only the owner can sign in. Run the query below after a week of real use to fill this in.

### Production, first request in a new isolate

| Request                      | Range over the last day |
| ---------------------------- | ----------------------- |
| `GET /health`                | 28–52 ms                |
| `GET /auth/session`          | 36–64 ms                |
| `GET /auth/google`           | 30–116 ms               |
| `GET /api/issues/mine` (401) | 37 ms                   |

Every Worker path pays this once per isolate, `/health` included, so it is not sync work. It is most likely the Effect Layer graph (the HttpApi router, its Schemas and the services) being built inside the first `fetch`. A personal app with little traffic starts new isolates often, so many requests are first requests. Cloudflare served all of these; none failed with error 1102. This is the main CPU risk, tracked in [#15](https://github.com/ahargunyllib/padukan/issues/15).

The MCP server ([ADR 0009](../adr/0009-mcp-server-with-access-tokens.md)) adds to this graph: registering its 12 tools builds their JSON Schemas. On an Apple M-series laptop under Node, that took about 6 ms the first time and about 1 ms after. It has not been measured in production yet.

### Local, warm, per request

`vp run dev` on an Apple M-series laptop, the fake Linear Provider, one Connection with 8 open Issues. The number is the `workerd` process's CPU time across many requests, divided by the count. It is an upper bound: it also counts workerd's HTTP handling, the local SQLite that plays D1 (in production D1 runs outside the Worker), and the fake Linear GraphQL server, which runs in the same Worker.

| Request                                     | n   | Average |
| ------------------------------------------- | --- | ------- |
| `GET /health`                               | 100 | 0.8 ms  |
| `GET /api/issues/mine`                      | 100 | 2.6 ms  |
| Sync, skipped because it ran under 30 s ago | 100 | 2.0 ms  |
| Sync, incremental pull with no changes      | 60  | 3.8 ms  |
| Sync, first pull that rewrites 5 Issues     | 40  | 5.8 ms  |

## What this means

- **A warm sync fits.** An incremental sync, the request the 60 s poll sends, costs 2–4 ms. That leaves room under 10 ms.
- **Writes cost about 0.4 ms per changed Issue locally**, SQLite included. A first pull of a large workspace (3 pages of 50) could pass 10 ms in one request. The cursor already caps a request at 3 pages, and only changed rows are written. If production shows first pulls over the limit, lower the page count for a first pull or write rows in one `batch`.
- **Cold isolates are the real problem**, not sync. See [#15](https://github.com/ahargunyllib/padukan/issues/15).

## How to measure again

### Production

Workers Logs keep `cpuTimeMs` and `wallTimeMs` for every invocation (`observability.logs` in `apps/api/src/worker.ts`). Query them with the Workers Observability API, with a token that has `workers-observability.read`. The `alchemy login` OAuth token has it.

```sh
curl -s "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/observability/telemetry/query" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
    "queryId": "padukan-cpu",
    "timeframe": { "from": '"$(($(date +%s) - 86400))000"', "to": '"$(date +%s)000"' },
    "view": "events",
    "limit": 2000,
    "parameters": { "filters": [
      { "key": "$workers.scriptName", "operation": "eq", "type": "string", "value": "api" }
    ] }
  }'
```

Each event has `$workers.event.path`, `$workers.event.response.status`, `$workers.cpuTimeMs` and `$workers.wallTimeMs`. Group by path. To see warm numbers, send many requests over one keep-alive connection: they land in the same isolate.

### Locally

1. Start `vp run dev` in `apps/api` and sign in.
2. Find the `workerd` process: `ps -axo pid,time,command | grep workerd`.
3. Read its CPU time with `ps -o cputime= -p <pid>` before and after a batch of requests, and divide by the count.
4. To force a sync instead of a skip, set `last_synced_at` to `NULL` on the Connection in the local D1 file under `apps/api/.alchemy/local/d1/` before each request. To force a first pull, also clear `sync_cursor`.
