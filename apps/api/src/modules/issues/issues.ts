import { Layer } from "effect";

import * as Actions from "./actions";
import * as Store from "./store";
import * as Sync from "./sync";

/** The issue Store, Sync and Actions. Needs the connections layer underneath. */
export const layer = Layer.mergeAll(Sync.layer, Actions.layer).pipe(
  Layer.provideMerge(Store.layer)
);
