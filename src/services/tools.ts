import type { Row } from "../graph/graph";
import type { Schema } from "../cypher/schema";
import {
  DistanceMetric,
  VectorIndexHealth_ServingState,
  type VectorSearchResponse,
} from "../protos/coordinode/v1/query/vector";
import type { VectorServiceClient } from "../protos/coordinode/v1/query/vector.client";
import type { TextServiceClient } from "../protos/coordinode/v1/query/text.client";
import type { RpcOptions } from "@protobuf-ts/runtime-rpc";
export type RecordView = Record<string, string>;
export type Inspection =
  | "Constraints"
  | "Indexes"
  | "Builds"
  | "Checks"
  | "Cluster"
  | "Health"
  | "Storage"
  | "Activity";
export interface Retrieval {
  label: string;
  property: string;
  values: number[];
  limit: number;
  metric: DistanceMetric;
  start: string;
  edge: string;
  depth: number;
  text: string;
}
export interface Hit {
  id: string;
  vector?: number;
  hybrid?: number;
  score?: number;
  snippet?: string;
  vectorRank?: number;
  hybridRank?: number;
  textRank?: number;
}
export interface Search {
  hits: Hit[];
  health: string[];
}
export interface Tools {
  /** Optional host assistant. The user must review the returned draft. */
  suggestCypher?: (
    question: string,
    schema: Schema,
    signal: AbortSignal,
  ) => Promise<string>;
  reports: Partial<
    Record<Inspection, (signal: AbortSignal) => Promise<RecordView[]>>
  >;
  repairs?: (operation: bigint, signal: AbortSignal) => Promise<RecordView[]>;
  index?: (
    op: "Check" | "Reindex" | "Cancel build" | "Cancel check",
    value: string,
    signal: AbortSignal,
  ) => Promise<RecordView>;
  retrieve?: (spec: Retrieval, signal: AbortSignal) => Promise<Search>;
  resolve?: (exclude: boolean, signal: AbortSignal) => Promise<string>;
  pending?: () => string | undefined;
}
export function fields(obj: object) {
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [
        k,
        typeof v === "object"
          ? JSON.stringify(v, (_, val) =>
              typeof val === "bigint" ? String(val) : val,
            )
          : String(v),
      ]),
  ) as RecordView;
}
export function retrieval(
  vectors: VectorServiceClient,
  texts: TextServiceClient,
  options: (signal: AbortSignal) => RpcOptions,
) {
  return async (spec: Retrieval, signal: AbortSignal): Promise<Search> => {
    const { limit, label, property, values, metric, start, edge, depth, text } =
      spec;
    if (!Number.isInteger(limit) || limit < 1 || limit > 500)
      throw Error("Choose 1 to 500 results");
    if (!label || (!values.length && !text))
      throw Error("Enter a label and text or vector");
    if (values.length && !property) throw Error("Choose a vector property");
    if (
      start &&
      (!values.length ||
        !edge ||
        !/^\d+$/.test(start) ||
        BigInt(start) > 18446744073709551615n ||
        !Number.isInteger(depth) ||
        depth < 1 ||
        depth > 10)
    )
      throw Error("Provide a vector, start ID, relationship and 1 to 10 hops");
    const opts = options(signal);
    const pool = new Map<string, Hit>();
    const health: string[] = [];
    function hit(id: string) {
      let h = pool.get(id);
      if (!h) {
        h = { id };
        pool.set(id, h);
      }
      return h;
    }
    function merge(
      source: "vector" | "hybrid",
      { results, indexHealth }: VectorSearchResponse,
    ) {
      if (indexHealth)
        health.push(
          source +
            " · HNSW " +
            VectorIndexHealth_ServingState[indexHealth.servingState] +
            " · HLC " +
            indexHealth.indexedHlc +
            " " +
            indexHealth.offlineReason,
        );
      results.forEach(({ node, distance }, i) => {
        if (!node) throw Error("Search returned a missing node");
        const h = hit(String(node.nodeId));
        h[source] = distance;
        h[source === "vector" ? "vectorRank" : "hybridRank"] = i + 1;
      });
    }
    const common = { queryVector: { values }, metric, topK: limit };
    if (values.length)
      merge(
        "vector",
        await vectors.vectorSearch({ ...common, label, property }, opts)
          .response,
      );
    if (start)
      merge(
        "hybrid",
        await vectors.hybridSearch(
          {
            ...common,
            startNodeId: BigInt(start),
            edgeType: edge,
            maxDepth: depth,
            vectorProperty: property,
          },
          opts,
        ).response,
      );
    if (text) {
      const result = await texts.textSearch(
        { label, query: text, limit, fuzzy: false, language: "" },
        opts,
      ).response;
      result.results.forEach(({ nodeId, score, snippet }, i) =>
        Object.assign(hit(String(nodeId)), { score, snippet, textRank: i + 1 }),
      );
    }
    return { hits: [...pool.values()], health };
  };
}
export function evidence(rows: Row[]) {
  return rows.map(({ fields, paths }, i) => ({
    rank: i + 1,
    source: Object.entries(fields)
      .filter(([k]) => /\.__label__$/.test(k))
      .map(([k, label]) => label + " #" + fields[k.split(".")[0]!])
      .join(", "),
    scores: Object.entries(fields).filter(([k]) =>
      /score|distance|rank|similarity|candidate|weight|source|snippet/i.test(k),
    ),
    paths: Object.values(paths).map((p) =>
      p.nodes
        .map((n, j) =>
          j === 0
            ? n
            : (p.rels[j - 1]!.source === p.nodes[j - 1] ? " → " : " ← ") +
              p.rels[j - 1]!.edgeType +
              " " +
              n,
        )
        .join(""),
    ),
  }));
}
