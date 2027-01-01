import {
  check,
  complete,
  format,
  type Catalog,
} from "@structured-world/coordinode-cypher";

type Request = {
  id: number;
  action: "format" | "check" | "complete";
  text: string;
  schema: Catalog;
  pos: number;
};

self.onmessage = ({
  data: { id, action, text, schema, pos },
}: MessageEvent<Request>) => {
  try {
    if (action === "format") postMessage({ id, formatted: format(text) });
    else if (action === "complete")
      postMessage({ id, ...complete(text, pos, schema) });
    else postMessage({ id, ...check(text) });
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
};
