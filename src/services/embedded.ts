import type { Execute, Explain } from "../graph/graph";
import type { Row } from "../protos/inspect";
import { editable } from "./values";
import { parseScalar, type Editor } from "../graph/properties";
import type { LoadSchema } from "../cypher/schema";
import { GrpcWebFetchTransport } from "@protobuf-ts/grpcweb-transport";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { InspectorClient } from "../protos/inspect.client";

function rpcError(error: unknown): never {
  if (error instanceof RpcError) {
    let message: string;
    try {
      message = decodeURIComponent(error.message);
    } catch {
      throw error;
    }
    throw new Error(message, { cause: error });
  }
  throw error;
}
function unpack({ fields, paths, scalars, nodeTypes }: Row) {
  const cells = editable(scalars);
  const types = Object.fromEntries(cells.map((f) => [f.key, f.type]));
  const values = Object.fromEntries(cells.map((f) => [f.key, f.text]));
  return {
    fields: { ...fields, ...values },
    nodeTypes,
    types,
    paths: Object.fromEntries(
      Object.entries(paths).map(([k, p]) => [
        k,
        {
          nodes: p.nodes.map(String),
          rels: p.rels.map((h) => ({
            ...h,
            source: String(h.source),
            target: String(h.target),
          })),
        },
      ]),
    ),
  };
}
export function embedded(): {
  execute: Execute;
  explain: Explain;
  editor: Editor;
  schema: LoadSchema;
} {
  const client = new InspectorClient(
    new GrpcWebFetchTransport({ baseUrl: location.origin }),
  );

  return {
    async explain(query, abort) {
      return (
        await client.explain({ query }, { abort }).response.catch(rpcError)
      ).plan;
    },
    async execute(query, abort, parameters = {}) {
      const response = await client
        .inspect({ query, parameters }, { abort })
        .response.catch(rpcError);
      return {
        rows: response.rows.map(unpack),
        executionMs: Number(response.executionUs) / 1000,
        committed: response.commitTs !== undefined,
      };
    },
    schema: (abort) => client.schema({}, { abort }).response.catch(rpcError),
    editor: {
      async load(id, abort) {
        const { revision, properties } = await client
          .loadNode({ nodeId: BigInt(id) }, { abort })
          .response.catch(rpcError);
        return { id, revision, fields: editable(properties) };
      },
      async save({ id, revision }, changes, abort) {
        return unpack(
          await client
            .patchNode(
              {
                nodeId: BigInt(id),
                revision,
                changes: Object.fromEntries(
                  changes.map((f) => [f.key, parseScalar(f)]),
                ),
              },
              { abort },
            )
            .response.catch(rpcError),
        );
      },
    },
  };
}
