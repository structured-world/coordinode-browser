import { GrpcWebFetchTransport } from "@protobuf-ts/grpcweb-transport";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { PropertyValue } from "../protos/coordinode/v1/common/types";
import {
  ExecuteCypherRequest,
  type ExecuteCypherResponse,
} from "../protos/coordinode/v1/query/cypher";
import { CypherServiceClient } from "../protos/coordinode/v1/query/cypher.client";
import { SchemaServiceClient } from "../protos/coordinode/v2/graph/schema.client";
import { display, editable, scalar } from "./values";
import type { LoadSchema } from "../cypher/schema";
import type { Execute, Row, Explain } from "../graph/graph";
import { parseScalar, type Editor } from "../graph/properties";

function unpack({ columns, rows }: ExecuteCypherResponse): Row[] {
  return rows.map(({ values }) => {
    if (values.length !== columns.length)
      throw Error("Result columns do not match row");
    const row: Row = {
      fields: Object.create(null),
      paths: Object.create(null),
      types: Object.create(null),
    };
    values.forEach((v, i) => {
      const key = columns[i]!;
      if (v.value.oneofKind === "pathValue") {
        const path = v.value.pathValue;
        row.paths[key] = {
          nodes: path.nodes.map(String),
          rels: path.rels.map((h) => ({
            source: String(h.source),
            target: String(h.target),
            edgeType: h.edgeType,
            ...(h.discriminator
              ? { discriminator: PropertyValue.toJsonString(h.discriminator) }
              : {}),
          })),
        };
      } else {
        row.fields[key] = display(v);
        const type = scalar(v);
        if (type) row.types![key] = type;
      }
    });
    return row;
  });
}

export function server(
  origin: string,
  namespace: string,
): { execute: Execute; editor: Editor; schema: LoadSchema; explain: Explain } {
  const transport = new GrpcWebFetchTransport({
    baseUrl: origin,
    format: "binary",
  });
  const client = new CypherServiceClient(transport);
  const catalog = new SchemaServiceClient(transport);
  function options(signal: AbortSignal) {
    if (
      !URL.canParse(origin) ||
      !["http:", "https:"].includes(new URL(origin).protocol)
    )
      throw Error("Enter a gRPC-Web URL starting with http:// or https://");
    if (!namespace) throw Error("Enter a namespace");
    return { abort: signal, meta: { "x-coordinode-namespace": namespace } };
  }
  async function request(
    query: string,
    signal: AbortSignal,
    parameters: Record<string, PropertyValue> = {},
  ) {
    try {
      return await client.executeCypher(
        ExecuteCypherRequest.create({ query, parameters }),
        options(signal),
      ).response;
    } catch (error) {
      if (error instanceof RpcError) {
        let message: string;
        try {
          message = decodeURIComponent(error.message);
        } catch {
          throw error;
        }
        throw new Error(error.code + " · " + message, { cause: error });
      }
      throw error;
    }
  }
  function node(id: string): PropertyValue {
    if (!/^\d+$/.test(id) || BigInt(id) > 9223372036854775807n)
      throw Error("Invalid Cypher node ID");
    return { value: { oneofKind: "intValue", intValue: BigInt(id) } };
  }
  return {
    async schema(signal) {
      const opts = options(signal);
      const [{ labels }, { edgeTypes }] = await Promise.all([
        catalog.listLabels({}, opts).response,
        catalog.listEdgeTypes({}, opts).response,
      ]);
      return {
        labels: labels.map((l) => ({
          name: l.name,
          properties: [...l.properties, ...l.computedProperties].map(
            (p) => p.name,
          ),
        })),
        relationships: edgeTypes.map((t) => ({
          name: t.name,
          discriminator: t.discriminator,
          properties: t.properties.map((p) => p.name),
        })),
      };
    },
    async explain(query, signal) {
      const { plan } = await client.explainCypher(
        { query, parameters: {} },
        options(signal),
      ).response;
      if (!plan?.details.explain) throw Error("No execution plan returned");
      return plan.details.explain;
    },
    async execute(query, signal, parameters) {
      const response = await request(query, signal, parameters);
      return {
        rows: unpack(response),
        executionMs: response.stats
          ? Number(response.stats.executionTimeMs)
          : undefined,
        committed: Boolean(response.stats?.commitTs),
      };
    },
    editor: {
      async load(id, signal) {
        const { columns, rows } = await request(
          "MATCH (n) WHERE id(n) = $node RETURN properties(n) AS attrs, recordVersion(n) AS rev",
          signal,
          { node: node(id) },
        );
        if (!rows.length) throw Error("Node no longer exists");
        const attrs = rows[0]!.values[columns.indexOf("attrs")]?.value;
        const rev = rows[0]!.values[columns.indexOf("rev")]?.value;
        if (
          attrs?.oneofKind !== "mapValue" ||
          rev?.oneofKind !== "bytesValue" ||
          rev.bytesValue.length !== 8 ||
          !rev.bytesValue.some(Boolean)
        )
          throw Error("No valid node revision or properties returned");
        return {
          id,
          revision: rev.bytesValue,
          fields: editable(attrs.mapValue.entries),
        };
      },
      async save(snapshot, changes, signal) {
        const entries = Object.fromEntries(
          changes.map((f) => [f.key, parseScalar(f)]),
        );
        const response = await request(
          "MATCH (n) WHERE id(n) = $node AND recordVersion(n) = $rev SET n += $patch RETURN n",
          signal,
          {
            node: node(snapshot.id),
            rev: {
              value: { oneofKind: "bytesValue", bytesValue: snapshot.revision },
            },
            patch: { value: { oneofKind: "mapValue", mapValue: { entries } } },
          },
        );
        if (!response.rows.length)
          throw Error(
            "Node changed or was removed. Reload to compare before saving.",
          );
        return unpack(response)[0]!;
      },
    },
  };
}
