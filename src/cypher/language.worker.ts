import {
  autocomplete,
  formatQuery,
  lintCypherQuery,
  type DbSchema,
} from "@neo4j-cypher/language-support";
type Request = {
  id: number;
  action: "format" | "check" | "complete";
  text: string;
  schema: DbSchema;
  pos: number;
};
self.onmessage = ({
  data: { id, action, text, schema, pos },
}: MessageEvent<Request>) => {
  try {
    if (action === "format") {
      postMessage({ id, formatted: formatQuery(text).formattedQuery });
      return;
    }
    if (action === "complete") {
      const items = autocomplete(text, schema, {
        caretPosition: pos,
        manual: true,
      });
      postMessage({
        id,
        options: items.map((i) => ({
          label: i.label,
          detail: i.detail,
          apply: i.insertText ?? i.label,
        })),
      });
      return;
    }
    const { diagnostics, symbolTables } = lintCypherQuery(text, schema);
    postMessage({
      id,
      diagnostics: diagnostics.map((d) => ({
        from: d.offsets.start,
        to: d.offsets.end,
        message: d.message,
        severity: "warning",
        source: "Cypher",
      })),
      symbols: symbolTables?.flat(),
    });
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
};
