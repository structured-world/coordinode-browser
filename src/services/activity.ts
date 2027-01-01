import type { RpcInterceptor } from "@protobuf-ts/runtime-rpc";
import { risk } from "../cypher/workbench";

// Report client-observed RPC outcomes. A transport failure does not establish rollback.
export interface Activity {
  at: string;
  method: string;
  outcome: string;
  durationMs: number;
  action?: ReturnType<typeof risk>;
}
export type Audit = (event: Readonly<Activity>) => void | Promise<void>;
export function activity(audit?: Audit) {
  const recent: Activity[] = [];
  const interceptor: RpcInterceptor = {
    interceptUnary(next, method, input, options) {
      const start = performance.now();
      const call = next(method, input, options);
      const action =
        "query" in input &&
        typeof input.query === "string" &&
        ["ExecuteCypher", "Inspect"].includes(method.name)
          ? risk(input.query)
          : undefined;
      async function record(outcome: string) {
        const event: Activity = {
          at: new Date().toISOString(),
          method: method.name,
          outcome,
          durationMs: Math.round(performance.now() - start),
          ...(action ? { action } : {}),
        };
        recent.unshift(Object.freeze(event));
        if (recent.length > 100) recent.pop();
        try {
          await audit?.(event);
        } catch {
          console.error("The host could not record database activity");
        }
      }
      void call.status.then(
        (result) => record(result.code),
        (error) =>
          record(typeof error?.code === "string" ? error.code : "UNKNOWN"),
      );
      return call;
    },
  };
  return {
    interceptor,
    report: async () =>
      recent.map((e) => ({ ...e, durationMs: String(e.durationMs) })),
  };
}
