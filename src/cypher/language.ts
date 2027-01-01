import type { Diagnostic } from "@codemirror/lint";
import type { Completion } from "@codemirror/autocomplete";
import type { Schema } from "./schema";
import type { InjectionKey } from "vue";
export const languageKey: InjectionKey<ReturnType<typeof language>> =
  Symbol("Cypher");
type Reply = {
  id: number;
  error?: string;
  formatted?: string;
  diagnostics?: Diagnostic[];
  symbols?: {
    variable: string;
    definitionPosition: number;
    types: string[];
    references: number[];
  }[];
  options?: Completion[];
};
export function language() {
  let worker: Worker | undefined,
    id = 0;
  const requests = new Map<
    number,
    { resolve: (r: Reply) => void; reject: (e: Error) => void }
  >();
  function stop(reason: string) {
    worker?.terminate();
    worker = undefined;
    for (const p of requests.values()) p.reject(Error(reason));
    requests.clear();
  }
  function run(
    action: "check" | "format" | "complete",
    text: string,
    s: Schema,
    pos?: number,
  ) {
    if (!worker) {
      worker = new Worker(new URL("./language.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        const entry = requests.get(data.id);
        requests.delete(data.id);
        if (data.error) entry?.reject(Error(data.error));
        else entry?.resolve(data);
      };
      worker.onerror = (e) => stop(e.message || "Language service unavailable");
    }
    const schema = {
      labels: s.labels.map((l) => l.name),
      relationshipTypes: s.relationships.map((l) => l.name),
      propertyKeys: [
        ...new Set(
          [...s.labels, ...s.relationships].flatMap((e) => e.properties),
        ),
      ],
    };
    const current = ++id;
    worker.postMessage({ id: current, action, text, schema, pos });
    return new Promise<Reply>((resolve, reject) =>
      requests.set(current, { resolve, reject }),
    );
  }
  return { run, stop };
}
