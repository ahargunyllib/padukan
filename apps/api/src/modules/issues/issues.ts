import { Layer } from "effect";

import * as Store from "./store";
import * as Sync from "./sync";

/** The issue Store and Sync. Needs the connections layer underneath. */
export const layer = Sync.layer.pipe(Layer.provideMerge(Store.layer));
