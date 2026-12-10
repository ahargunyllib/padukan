import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import Worker, { Database } from "./src/worker.ts";

class Api extends Alchemy.Stack<
  Api,
  {
    url: string;
  }
>()("Api") {}

export default Api.make(
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* effect() {
    const worker = yield* Worker;
    const database = yield* Database;

    return {
      url: worker.url.as<string>(),
      database: database.databaseName,
    };
  })
);
