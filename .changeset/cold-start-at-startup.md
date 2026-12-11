---
"api": patch
---

Serve one `/health` during the Worker's init, so V8 compiles the request path before the first real request. This pays off once Alchemy's `prewarm: true` runs the init at isolate startup. Add `scripts/cold-start.ts` to measure the cold start.
