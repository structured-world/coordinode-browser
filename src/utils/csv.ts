function cell(value: string) {
  // Spreadsheet readers can interpret even quoted cells as formulas.
  const text =
    /^\s*[=+@-]/.test(value) && !/^-[0-9]+(?:\.[0-9]+)?$/.test(value)
      ? "'" + value
      : value;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function csv(columns: string[], rows: Record<string, string>[]) {
  return (
    [
      columns.map(cell).join(","),
      ...rows.map((row) =>
        columns
          .map((c) => (Object.hasOwn(row, c) ? cell(row[c]!) : ""))
          .join(","),
      ),
    ].join("\r\n") + "\r\n"
  );
}
