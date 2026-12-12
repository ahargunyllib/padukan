---
"api": patch
---

Sync no longer fails when one pull brings back more than about 100 Issues. Padukan used to look them all up in one D1 query, which D1 refused. The Connection then stayed stuck on that pull, and Issues closed in the Provider stayed open in Padukan. Padukan now looks them up in chunks.
