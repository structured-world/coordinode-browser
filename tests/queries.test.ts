import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bind,
  compare,
  names,
  pageQuery,
  nextPage,
  phrase,
  risk,
  readDraft,
} from "../src/cypher/workbench.ts";
import { useExplorer } from "../src/stores/explorer.ts";
import { conflicts } from "../src/cypher/schema.ts";
import { createPinia } from "pinia";
import { type Bindings, type Row } from "../src/graph/graph.ts";

// An embedded label may have no declarations before the first result is loaded.
test("find an undeclared property without sampling the label first", () => {
  const labels = [{ name: "Person", properties: [] }];
  const draft = phrase("Find Person where name is Ada", {
    labels,
    relationships: [],
  });
  assert.equal(
    draft.query,
    "MATCH (n:`Person`) WHERE n.`name` = $value RETURN n LIMIT 50",
  );
  assert.deepEqual(draft.parameters, [
    { key: "value", type: "String", text: "Ada" },
  ]);
});

// Only report contradictions in observed scalar values, not missing fields.
test("flag mixed types in result rows and changes from declared types", () => {
  const labels = [
    {
      name: "Book",
      properties: ["pages", "year"],
      types: { pages: "INT64", year: "INT" },
    },
  ];
  const row: Row = {
    fields: { "n.__label__": "Book", "n.pages": "89", "n.title": "Title" },
    paths: {},
    types: { "n.pages": "String", "n.title": "String" },
  };
  const other: Row = {
    fields: { "m.__label__": "Book", "m.title": "7" },
    paths: {},
    types: { "m.title": "Integer" },
  };
  assert.deepEqual(conflicts({ labels, relationships: [] }, [row, other]), [
    "Node Book.pages · Integer / String",
    "Node Book.title · String / Integer",
  ]);
});

// A partial edit must not expose parameters or write verbs inside an unfinished token.
test("ignore the rest of unterminated strings, identifiers and comments", () => {
  for (const prefix of ["'", '"', "`", "/*"]) {
    const query = "RETURN $actual, " + prefix + " $hidden DROP";
    assert.deepEqual(names(query), ["actual"]);
    assert.equal(risk(query), "read");
  }
  for (const quote of ["'", '"']) {
    const escaped = ("\\" + quote).repeat(10000);
    assert.deepEqual(names("RETURN " + quote + escaped + "$hidden"), []);
    assert.deepEqual(names("RETURN " + quote + escaped + quote + ", $x"), ["x"]);
  }
  assert.equal(risk("RETURN 1 /*" + "a/*".repeat(10000) + " DELETE"), "read");
});

// The parser allows comments before the identifier and backticks around parameter names.
test("bind quoted and contextual parameter names once", () => {
  const sql = "RETURN $`order number`, $ /* $skip */ delete, $// comment\n`order number`";
  assert.deepEqual(names(sql), ["order number", "delete"]);
  assert.equal(risk(sql), "read");
  assert.equal(risk("MATCH (n) SET n.x = $delete"), "write");
  assert.equal(risk("/* preview */ EXPLAIN DELETE n"), "plan");
});

// A quoted draft must not truncate an imported key or expose its contents as code.
test("preserve doubled backticks in draft parameter bindings", () => {
  const key = "order`number";
  const query = "RETURN $`order``number`, $ /* comment */ `order``number`";
  const draft = readDraft({
    name: "Invoice",
    query,
    parameters: [{ key, type: "String", text: "invoice" }],
  });
  assert.deepEqual(names(query), [key]);
  assert.deepEqual(bind(draft.parameters, draft.query)[key]!.value, {
    oneofKind: "stringValue",
    stringValue: "invoice",
  });
  assert.deepEqual(names("RETURN $`order`` $hidden DROP"), []);
  assert.equal(risk("RETURN $`order`` $hidden DROP`"), "read");
  assert.deepEqual(names("RETURN $````, $next"), ["`", "next"]);
});

// Quoted examples, comments and repeated references never create phantom inputs.
test("bind only live parameters and preserve int64 values", () => {
  const sql =
    "MATCH (n) WHERE n.id = $key /* $comment */ RETURN '$literal', n.\u0060$field\u0060, $v, $key // $unused";
  assert.deepEqual(names(sql), ["key", "v"]);
  const result = bind(
    [
      { key: "key", type: "Integer", text: "9007199254740993" },
      { key: "v", type: "Vector", text: "[1,-2.5]" },
    ],
    sql,
  );
  assert.deepEqual(result.key!.value, {
    oneofKind: "intValue",
    intValue: 9007199254740993n,
  });
  assert.deepEqual(result.v!.value, {
    oneofKind: "vectorValue",
    vectorValue: { values: [1, -2.5] },
  });
  assert.throws(() => bind([], "RETURN $missing"), /missing/);
  for (const text of ["[]", "[1e50]", "[null]", "[true]", "{}"])
    assert.throws(() =>
      bind([{ key: "v", text, type: "Vector" }], "RETURN $v"),
    );
});
// PROFILE must execute exactly once and use the same typed arguments for both calls.
test("profile binds the statement and retains stats", async () => {
  const { store } = useExplorer(createPinia(), "profile");
  store.query = "PROFILE RETURN $a";
  store.parameters = [{ key: "a", type: "Boolean", text: "true" }];
  const calls: (Bindings | undefined)[] = [];
  await store.run(
    async (q, s, p) => {
      calls.push(p);
      return {
        rows: [],
        committed: false,
        executionMs: 4,
        stats: { count: "0" },
      };
    },
    async (q, s, p) => {
      calls.push(p);
      return "plan";
    },
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  assert.deepEqual(calls[0]?.a?.value, {
    oneofKind: "boolValue",
    boolValue: true,
  });
  assert.equal(store.plan?.executionMs, 4);
  assert.equal(store.stats.count, "0");
});
// Result order and object insertion order do not imply a change. Duplicates and types do.
test("compare typed multisets", () => {
  const row: Row = { fields: { n: "1", a: "2" }, paths: {} };
  const reversed: Row = { paths: {}, fields: { a: "2", n: "1" } };
  const typed: Row = { ...row, types: { n: "Integer" } };
  assert.deepEqual(compare([row, row], [reversed, typed]), {
    unchanged: 1,
    added: [typed],
    removed: [row],
  });
});
// The paging cursor must retain escaped labels, property filters and large identifiers.
test("page ordered samples without changing other statements", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({
    fields: { n: String(9007199254740993n + BigInt(i)) },
    paths: {},
  }));
  const first = pageQuery("A\u0060B", "owner", "");
  assert.equal(
    nextPage(first, rows),
    pageQuery("A\u0060B", "owner", rows.at(-1)!.fields.n),
  );
  assert.equal(nextPage("CREATE (n) RETURN n", rows), undefined);
  assert.equal(nextPage(first, rows.slice(1)), undefined);
});
// Local phrases are previewed against the real schema and cannot interpolate user values.
test("schema search keeps data separate from Cypher", () => {
  const schema = {
    labels: [{ name: "Book", properties: ["name"] }],
    relationships: [],
  };
  const draft = phrase("find book where name is Ada DELETE x", schema);
  assert.equal(draft.parameters[0]?.text, "Ada DELETE x");
  assert.equal(risk(draft.query), "read");
  assert.equal(risk("PROFILE MATCH (n) DETACH DELETE n"), "destructive");
  assert.equal(risk("RETURN 'DROP INDEX'"), "read");
  assert.throws(() => phrase("count Missing", schema));
  assert.throws(() => readDraft({ query: "RETURN 1", parameters: [{}] }));
});
