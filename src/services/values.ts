import { PropertyValue } from "../protos/coordinode/v1/common/types";
import type { Scalar, Field } from "../graph/properties";
export function display(cell: PropertyValue): string {
  const v = cell.value;
  switch (v.oneofKind) {
    case undefined:
      return "null";
    case "stringValue":
      return v.stringValue;
    case "intValue":
      return String(v.intValue);
    case "boolValue":
      return String(v.boolValue);
    case "floatValue":
      return String(v.floatValue);
    case "timestampValue":
      return String(v.timestampValue.unixMicros);
    case "mapValue":
      return JSON.stringify(
        Object.fromEntries(
          Object.entries(v.mapValue.entries).map(([k, x]) => [k, display(x)]),
        ),
      );
    case "listValue":
      return JSON.stringify(v.listValue.values.map(display));
    default:
      return JSON.stringify(
        Object.values(PropertyValue.toJson(cell) as object)[0],
      );
  }
}
export function scalar(cell: PropertyValue): Scalar | undefined {
  switch (cell.value.oneofKind) {
    case "intValue":
      return "Integer";
    case "floatValue":
      return "Float";
    case "boolValue":
      return "Boolean";
    case "stringValue":
      return "String";
    case "timestampValue":
      return "Timestamp (µs)";
  }
}

export function editable(entries: Record<string, PropertyValue>) {
  const fields: Field[] = [];
  for (const [key, cell] of Object.entries(entries)) {
    const type = scalar(cell);
    if (type) fields.push({ key, type, text: display(cell) });
  }
  return fields.sort((a, b) => a.key.localeCompare(b.key));
}
