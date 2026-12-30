import type { PropertyValue } from "../protos/coordinode/v1/common/types";
import type { Row } from "./graph";

export type Scalar =
  "String" | "Integer" | "Float" | "Boolean" | "Timestamp (µs)";
export type Field = { key: string; type: Scalar; text: string };
export type Snapshot = { id: string; revision: Uint8Array; fields: Field[] };
export interface Editor {
  load(id: string, signal: AbortSignal): Promise<Snapshot>;
  save(snapshot: Snapshot, changes: Field[], signal: AbortSignal): Promise<Row>;
}

export class InvalidScalar extends Error {}
export function parseScalar({ key, type, text }: Field): PropertyValue {
  switch (type) {
    case "String":
      return { value: { oneofKind: "stringValue", stringValue: text } };
    case "Boolean":
      if (text !== "true" && text !== "false")
        throw new InvalidScalar(key + " requires true or false");
      return { value: { oneofKind: "boolValue", boolValue: text === "true" } };
    case "Float":
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ||
        !Number.isFinite(Number(text))
      )
        throw new InvalidScalar(key + " requires a finite decimal value");
      return { value: { oneofKind: "floatValue", floatValue: Number(text) } };
    case "Timestamp (µs)":
    case "Integer": {
      if (
        !/^-?\d{1,19}$/.test(text) ||
        BigInt.asIntN(64, BigInt(text)) !== BigInt(text)
      )
        throw new InvalidScalar(key + " requires a signed 64-bit integer");
      const n = BigInt(text);
      return type === "Integer"
        ? { value: { oneofKind: "intValue", intValue: n } }
        : {
            value: {
              oneofKind: "timestampValue",
              timestampValue: { unixMicros: n },
            },
          };
    }
  }
}
