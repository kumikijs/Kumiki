import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import {
  checkSource,
  codesOf,
  errorCodesOf,
  pointedErrorsOf,
  pointedParseErrorOf,
  reservedTypeNameMessage,
} from "./helpers/diagnostics.ts";
import {
  EXPECT,
  GIVEN,
  property,
  reducerTest,
  reducerTestOn,
  withTest,
} from "./helpers/test-layer.ts";

/** Every field of the standard `Route` but `path`, as an expected route has to write them. */
const REST_OF_ROUTE = `pattern: "/", params: {}, query: {}, hash: None`;

describe("a call in a test body resolves like a call anywhere else", () => {
  it("reports an undefined call in a property-test invariant", () => {
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "doubel(n) == n * 2"))).toEqual([
      "E0116",
    ]);
  });

  it("accepts the declared one", () => {
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "double(n) == n * 2"))).toEqual([]);
  });

  it("reports one in a reducer-test `given`", () => {
    expect(codesOf(reducerTest(`{slots: {count: doubel(1)}}`, EXPECT))).toEqual(["E0116"]);
  });

  it("reports one in a reducer-test `expect`", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: doubel(1)}, effects: []}`))).toEqual([
      "E0116",
    ]);
  });

  it("reports one in an `expect.panic`", () => {
    expect(codesOf(reducerTest(GIVEN, `{panic: doubel(1)}`))).toEqual(["E0116"]);
  });

  it("reports one in a mock's payload", () => {
    const given = `{slots: {count: 0}, event: {type: ui.click, target: B}, mocks: {persist: err(doubel(1))}}`;
    expect(codesOf(reducerTest(given, EXPECT))).toEqual(["E0116"]);
  });

  it("reports one in a tile-test's `in`", () => {
    const src = withTest(`    tile-test Greeting
        given  = {slots: {}, in: doubel(1)}
        expect = heading("Hi, 2")`);
    expect(codesOf(src)).toEqual(["E0116"]);
  });

  it("reports one in an episode-test `expect`", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {count: doubel(1)}, no-panics: true}`);
    expect(codesOf(src)).toEqual(["E0116"]);
  });
});

describe("the schema positions are not expressions, and are not read as any", () => {
  it("accepts the event's type and target", () => {
    expect(codesOf(reducerTest(GIVEN, EXPECT))).toEqual([]);
  });

  it("accepts an effect in `expect.effects`, in both spellings", () => {
    const src = withTest(`    reducer-test save
        given  = {slots: {count: 1}, event: {type: ui.click, target: S}}
        expect = {slots: {count: 1}, effects: [persist(1)]}`);
    expect(codesOf(src)).toEqual([]);
    expect(codesOf(src.replace("persist(1)", "persist"))).toEqual([]);
  });

  it("accepts every mock spelling", () => {
    const mock = (v: string) =>
      reducerTest(
        `{slots: {count: 0}, event: {type: ui.click, target: B}, mocks: {persist: ${v}}}`,
        EXPECT,
      );
    for (const v of ["ok(())", 'err("x")', "delay(10, ok(()))"]) {
      expect(codesOf(mock(v)), v).toEqual([]);
    }
  });

  it("accepts `from-log` and `ignore` in an episode-test's mocks", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {persist: from-log}
        expect = {slots-equal: from-log, no-panics: true}`);
    expect(codesOf(src)).toEqual([]);
  });

  it("accepts `run-reducer`, which is a callee no other position has", () => {
    const inv = "run-reducer(inc).run-reducer(inc).slots.count == n + 2";
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", inv))).toEqual([]);
  });

  it("still reports a `run-reducer` target that is not a reducer", () => {
    const inv = "run-reducer(nope).slots.count == n";
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", inv))).toEqual(["E0102"]);
  });
});

describe("a slot key names a slot", () => {
  it("reports one that does not, in `given`", () => {
    expect(codesOf(reducerTest(`{slots: {conut: 3}}`, EXPECT))).toEqual(["E0103"]);
  });

  it("reports one that does not, in `expect`", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {conut: 1}, effects: []}`))).toEqual(["E0103"]);
  });

  it("reports one in an episode-test's `slots-equal`", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {conut: 1}, no-panics: true}`);
    expect(codesOf(src)).toEqual(["E0103"]);
  });

  it("accepts the slots the program declares", () => {
    expect(codesOf(reducerTest(`{slots: {count: 0, label: "x"}}`, EXPECT))).toEqual([]);
  });

  it("accepts the route slot, which no program can declare", () => {
    expect(codesOf(reducerTest(`{slots: {count: 0, route: {path: "/x"}}}`, EXPECT))).toEqual([]);
    expect(
      codesOf(
        reducerTest(
          GIVEN,
          `{slots: {count: 1, route: {path: "/x", ${REST_OF_ROUTE}}}, effects: []}`,
        ),
      ),
    ).toEqual([]);
  });

  it("accepts it in an episode-test's `slots-equal`", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {route: {path: "/x", ${REST_OF_ROUTE}}}, no-panics: true}`);
    expect(codesOf(src)).toEqual([]);
  });

  it("reports a field the route slot does not have", () => {
    expect(codesOf(reducerTest(`{slots: {route: {pathh: "/x"}}}`, EXPECT))).toEqual(["E0108"]);
  });

  it("reports a route seed that is not a record", () => {
    expect(codesOf(reducerTest(`{slots: {route: "/x"}}`, EXPECT))).toEqual(["E0201"]);
  });
});

describe("a slot value is a value of the slot's type", () => {
  const mismatch = (message: string, text: string) => ({ code: "E0201", message, text });
  const noField = (name: string, text: string) => ({
    code: "E0108",
    message: `The "route" slot has no field "${name}" ("path" / "pattern" / "params" / "query" / "hash")`,
    text,
  });

  it("reports a Text written for an Int, in `given.slots` and in `expect.slots`", () => {
    const src = reducerTest(
      `{slots: {count: "5"}, event: {type: ui.click, target: B}}`,
      `{slots: {count: "51"}, effects: []}`,
    );
    expect(pointedErrorsOf(src)).toEqual([
      mismatch("Expected Int but got Text", `"5"}, event: {type: ui.click, target: B}}`),
      mismatch("Expected Int but got Text", `"51"}, effects: []}`),
    ]);
  });

  it("accepts the values the slot takes", () => {
    const src = reducerTest(
      `{slots: {count: 5}, event: {type: ui.click, target: B}}`,
      `{slots: {count: 6}, effects: []}`,
    );
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it("reports one in the multi-step form's seed and expectation, checked as the single-step form's are", () => {
    const src = withTest(`    reducer-test save
        given  = {slots: {count: "1"}, event: {type: ui.click, target: S},
                  mocks: {persist: err("disk full")}}
        expect = {slots: {label: 404}, effects: []}`);
    expect(pointedErrorsOf(src)).toEqual([
      mismatch("Expected Int but got Text", `"1"}, event: {type: ui.click, target: S},`),
      mismatch("Expected Text but got Int", "404}, effects: []}"),
    ]);
  });

  it("reports one in an episode-test's `slots-equal` record", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {count: "3"}, no-panics: true}`);
    expect(pointedErrorsOf(src)).toEqual([
      mismatch("Expected Int but got Text", `"3"}, no-panics: true}`),
    ]);
  });

  it.each([
    [
      "a tile-test's `given.slots`",
      withTest(`    tile-test B
        given  = {slots: {count: "5"}}
        expect = button(text="+", onClick=inc)`),
      [mismatch("Expected Int but got Text", `"5"}}`)],
    ],
    [
      "a property-test's `given.slots`, from a `for-all` name",
      property("{s: Text}", "{slots: {count: s}}", "s == s"),
      [mismatch("Expected Int but got Text", "s}}")],
    ],
  ])("reports one in %s", (_where, src, errors) => {
    expect(pointedErrorsOf(src)).toEqual(errors);
  });

  it("accepts a `<slots.X>` of the slot's type and an `<any-id>` in `expect.slots`", () => {
    const src = reducerTest(GIVEN, `{slots: {count: <slots.count>, label: <any-id>}, effects: []}`);
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it.each([
    ["a `path` that is not a Text", "{path: 5}", [mismatch("Expected Text but got Int", "5}}}")]],
    [
      "a `pattern` that is not a Text",
      "{pattern: 1}",
      [mismatch("Expected Text but got Int", "1}}}")],
    ],
    [
      "a `params` value that is not a Text",
      `{params: {"id": 7}}`,
      [mismatch("Expected Text but got Int", "7}}}}")],
    ],
    [
      "a `params` written as a record rather than a Map",
      `{params: {id: "7"}}`,
      [mismatch("Expected Map(Text, Text) but got {id: Text}", `{id: "7"}}}}`)],
    ],
    [
      "a `query` value that is not a Text",
      `{query: {"q": 1}}`,
      [mismatch("Expected Text but got Int", "1}}}}")],
    ],
    [
      "a bare Text for `hash`'s Option",
      `{hash: "top"}`,
      [mismatch("Expected Option(Text) but got Text", `"top"}}}`)],
    ],
    [
      "a `hash` payload that is not a Text",
      "{hash: Some(7)}",
      [mismatch("Expected Text but got Int", "7)}}}")],
    ],
    [
      "each field of the wrong type, in source order",
      `{path: 5, params: {"id": 7}, hash: "top"}`,
      [
        mismatch("Expected Text but got Int", `5, params: {"id": 7}, hash: "top"}}}`),
        mismatch("Expected Text but got Int", `7}, hash: "top"}}}`),
        mismatch("Expected Option(Text) but got Text", `"top"}}}`),
      ],
    ],
    [
      "a misspelt field, and the field after it",
      `{pathh: "/x", path: 5}`,
      [noField("pathh", `pathh: "/x", path: 5}}}`), mismatch("Expected Text but got Int", "5}}}")],
    ],
  ])("reports %s in a route seed", (_what, route, errors) => {
    expect(pointedErrorsOf(reducerTest(`{slots: {route: ${route}}}`, EXPECT))).toEqual(errors);
  });

  it.each([
    [
      "an `expect.slots`",
      reducerTest(GIVEN, `{slots: {route: {${REST_OF_ROUTE}, path: 7}}, effects: []}`),
      [mismatch("Expected Text but got Int", "7}}, effects: []}")],
    ],
    [
      "a `slots-equal` record",
      withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {route: {path: "/", pattern: "/", params: {}, query: {}, hash: "top"}}}`),
      [mismatch("Expected Option(Text) but got Text", `"top"}}}`)],
    ],
    [
      "a seed from a `for-all` name",
      property("{n: Int}", "{slots: {route: {path: n}}}", "n == n"),
      [mismatch("Expected Text but got Int", "n}}}")],
    ],
  ])("reports a route field of the wrong type in %s", (_where, src, errors) => {
    expect(pointedErrorsOf(src)).toEqual(errors);
  });

  it("reports a route value's own errors before its type's, as a declared slot's are", () => {
    expect(
      pointedErrorsOf(reducerTest("{slots: {route: {hash: Foo, path: nope}}}", EXPECT)),
    ).toEqual([
      { code: "E0103", message: 'Reference to undefined name "nope"', text: "nope}}}" },
      {
        code: "E0216",
        message: 'Variant "Foo" is not a member of type "Option(Text)"',
        text: "Foo, path: nope}}}",
      },
    ]);
  });

  it.each([
    [
      "a property-test seed of a `for-all` name and expressions over it",
      property("{n: Int}", "{slots: {count: n + 1, label: n.show}}", "n == n"),
    ],
    [
      "a whole route of the route's own types",
      reducerTest(
        `{slots: {route: {path: "/p/7", pattern: "/p/:id", params: {"id": "7"}, query: {}, hash: Some("top")}}}`,
        EXPECT,
      ),
    ],
    ["a route named in part", reducerTest("{slots: {route: {hash: None}}}", EXPECT)],
    [
      "a route field from a `for-all` name",
      property("{p: Text}", "{slots: {route: {path: p}}}", "p == p"),
    ],
    [
      "a wildcard for one route field in `expect.slots`",
      reducerTest(GIVEN, `{slots: {route: {path: <any-id>, ${REST_OF_ROUTE}}}, effects: []}`),
    ],
  ])("accepts %s", (_what, src) => {
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it.each([
    ["accepts a field of the type the runtime gives it", "{path: Int}", `{path: "/x"}`, []],
    [
      "reports a field of the type the program gives it",
      "{path: Int}",
      "{path: 5}",
      [mismatch("Expected Text but got Int", "5}}}")],
    ],
    [
      "reports a field only the program's `Route` declares",
      "{path: Text, extra: Int}",
      "{extra: 1}",
      [noField("extra", "extra: 1}}}")],
    ],
  ])("%s, beside a refused `type Route`", (_label, declared, route, errors) => {
    const src = `type Route = ${declared}\n${reducerTest(`{slots: {route: ${route}}}`, EXPECT)}`;
    // `Route` is reserved, so the declaration is E0231 and the field types stay the runtime's.
    const reserved = {
      code: "E0231",
      message: reservedTypeNameMessage("Route"),
      text: `type Route = ${declared}`,
    };
    expect(pointedErrorsOf(src)).toEqual([reserved, ...errors]);
  });
});

describe("an expected route names every field, where a seed names only the ones it needs", () => {
  const missing = (name: string, type: string, text: string) => ({
    code: "E0214",
    message:
      `Record literal is missing field "${name}" of type ${type}` +
      ' — an expected "route" is matched on every field, unlike a seed',
    text,
  });
  const allButPath = (text: string) => [
    missing("pattern", "Text", text),
    missing("params", "Map(Text, Text)", text),
    missing("query", "Map(Text, Text)", text),
    missing("hash", "Option(Text)", text),
  ];

  it.each([
    [
      "`expect.slots`",
      reducerTest(GIVEN, `{slots: {count: 1, route: {path: "/x"}}, effects: []}`),
      `{path: "/x"}}, effects: []}`,
    ],
    [
      "the multi-step form's `expect.slots`",
      withTest(`    reducer-test save
        given  = {slots: {count: 1}, event: {type: ui.click, target: S},
                  mocks: {persist: ok(())}}
        expect = {slots: {route: {path: "/x"}}, effects: []}`),
      `{path: "/x"}}, effects: []}`,
    ],
    [
      "a `slots-equal` record",
      withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {route: {path: "/x"}}, no-panics: true}`),
      `{path: "/x"}}, no-panics: true}`,
    ],
  ])("reports each field a route in %s leaves out, at the record", (_where, src, text) => {
    expect(pointedErrorsOf(src)).toEqual(allButPath(text));
  });

  it("reports them in the route's own field order, `path` included", () => {
    const text = "{hash: None}}, effects: []}";
    expect(
      pointedErrorsOf(reducerTest(GIVEN, "{slots: {route: {hash: None}}, effects: []}")),
    ).toEqual([
      missing("path", "Text", text),
      missing("pattern", "Text", text),
      missing("params", "Map(Text, Text)", text),
      missing("query", "Map(Text, Text)", text),
    ]);
  });

  it("reports a misspelt field as the route's, and the field it was meant to be as left out", () => {
    const src = reducerTest(
      GIVEN,
      `{slots: {route: {pathh: "/x", ${REST_OF_ROUTE}}}, effects: []}`,
    );
    expect(pointedErrorsOf(src)).toEqual([
      missing("path", "Text", `{pathh: "/x", ${REST_OF_ROUTE}}}, effects: []}`),
      {
        code: "E0108",
        message: `The "route" slot has no field "pathh" ("path" / "pattern" / "params" / "query" / "hash")`,
        text: `pathh: "/x", ${REST_OF_ROUTE}}}, effects: []}`,
      },
    ]);
  });

  it.each([
    ["a `given.slots` seed", reducerTest(`{slots: {route: {path: "/x"}}}`, EXPECT)],
    [
      "the multi-step form's seed",
      withTest(`    reducer-test save
        given  = {slots: {route: {path: "/x"}}, event: {type: ui.click, target: S},
                  mocks: {persist: ok(())}}
        expect = {slots: {count: 0}, effects: []}`),
    ],
    [
      "a tile-test seed",
      withTest(`    tile-test B
        given  = {slots: {route: {path: "/x"}}}
        expect = button(text="+", onClick=inc)`),
    ],
    ["a property-test seed", property("{p: Text}", "{slots: {route: {path: p}}}", "p == p")],
  ])("accepts a route named in part in %s", (_where, src) => {
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  const notARecord = (naming: string, text: string) => ({
    code: "E0201",
    message: `The "route" slot takes a record of "path" / "pattern" / "params" / "query" / "hash", ${naming}`,
    text,
  });
  const episodeExpecting = (route: string) =>
    withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {route: ${route}}, no-panics: true}`);

  it.each([
    [
      "`{}` in `expect.slots`",
      reducerTest(GIVEN, "{slots: {route: {}}, effects: []}"),
      "{}}, effects: []}",
    ],
    [
      "a wildcard in `expect.slots`",
      reducerTest(GIVEN, "{slots: {route: <any-id>}, effects: []}"),
      "<any-id>}, effects: []}",
    ],
    ["`{}` in a `slots-equal`", episodeExpecting("{}"), "{}}, no-panics: true}"],
  ])("reports %s as one E0201 that asks for every field", (_where, src, text) => {
    expect(pointedErrorsOf(src)).toEqual([notARecord("naming every one of them", text)]);
  });

  it("reports a wildcard in a `slots-equal` as outside a reducer-test, and as not a record", () => {
    const text = "<any-id>}, no-panics: true}";
    expect(pointedErrorsOf(episodeExpecting("<any-id>"))).toEqual([
      {
        code: "E0109",
        message: 'Test wildcard "<any-id>" is only valid inside a reducer-test `expect`',
        text,
      },
      notARecord("naming every one of them", text),
    ]);
  });

  it("reports `{}` in a seed as one E0201 that asks only for the fields the test needs", () => {
    expect(pointedErrorsOf(reducerTest("{slots: {route: {}}}", EXPECT))).toEqual([
      notARecord("naming as many of them as the test needs", "{}}}"),
    ]);
  });
});

describe("the other namespaces a test body names", () => {
  it("reports a ui event target that names no tile", () => {
    expect(
      codesOf(reducerTest(`{slots: {count: 0}, event: {type: ui.click, target: Nope}}`, EXPECT)),
    ).toEqual(["E0105"]);
  });

  it("reports an effect that is not declared, in both spellings", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: 1}, effects: [persistt(1)]}`))).toEqual([
      "E0104",
    ]);
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: 1}, effects: [persistt]}`))).toEqual([
      "E0104",
    ]);
  });

  it("keeps reporting a mock key that is not an effect", () => {
    const given = `{slots: {count: 0}, event: {type: ui.click, target: B}, mocks: {persistt: ok("x")}}`;
    expect(codesOf(reducerTest(given, EXPECT))).toEqual(["E0104"]);
  });
});

describe("what a test body may read", () => {
  it("accepts a slot reference, which lowers to a live read", () => {
    expect(codesOf(reducerTest(`{slots: {label: label}}`, EXPECT))).toEqual([]);
  });

  it("reports a name that is neither a slot nor a bind", () => {
    expect(codesOf(reducerTest(`{slots: {count: nope}}`, EXPECT))).toEqual(["E0103"]);
  });

  it("binds the `for-all` names in both `given` and `invariant`", () => {
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "n == n"))).toEqual([]);
  });

  it("knows what a `for-all` name is, not only that it exists", () => {
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "n.floor == n"))).toEqual([]);
    expect(codesOf(property("{s: Text}", "{slots: {label: s}}", "s.floor == 1"))).toEqual([
      "E0108",
    ]);
  });

  it("has no `$1` to read", () => {
    expect(codesOf(reducerTest(`{slots: {count: $1}}`, EXPECT))).toEqual(["E0103"]);
  });
});

describe("one mistake draws one diagnostic", () => {
  it("reports a wildcard in a `given` once", () => {
    expect(codesOf(reducerTest(`{slots: {count: <any-id>}}`, EXPECT))).toEqual(["E0109"]);
  });

  it("accepts a wildcard in a reducer-test `expect`", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: <any-id>}, effects: []}`))).toEqual([]);
  });

  it("reports a `<slots.X>` naming nothing once", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: <slots.conut>}, effects: []}`))).toEqual([
      "E0103",
    ]);
  });
});

describe("the target is a tile only when the trigger aims at one", () => {
  it("accepts a timer name", () => {
    const src = withTest(`    reducer-test tick
        given  = {slots: {count: 0}, event: {type: timer, target: countdown}}
        expect = {slots: {count: 1}, effects: []}`);
    expect(codesOf(src)).toEqual([]);
  });

  it("accepts an effect-outcome trigger with no target at all", () => {
    const src = withTest(`    reducer-test failed
        given  = {slots: {label: ""}, event: {type: persist.err, error: ""}}
        expect = {slots: {label: ""}, effects: []}`);
    expect(codesOf(src)).toEqual([]);
  });

  it("accepts an event that names no type at all", () => {
    const src = withTest(`    reducer-test inc
        given  = {slots: {count: 0}, event: {}}
        expect = {slots: {count: 1}, effects: []}`);
    expect(codesOf(src)).toEqual([]);
  });

  it("still reports a ui target, which is the one that names a tile", () => {
    expect(
      codesOf(reducerTest(`{slots: {count: 0}, event: {type: ui.click, target: Nope}}`, EXPECT)),
    ).toEqual(["E0105"]);
  });
});

describe("an effect outcome's `type` names the effect, as the trigger it stands for does", () => {
  /** A reducer-test of `failed`, which waits on `persist.err`, given an event of `type`. */
  const failedOn = (type: string) =>
    withTest(`    reducer-test failed
        given  = {slots: {label: ""}, event: {error: "", type: ${type}}}
        expect = {slots: {label: ""}, effects: []}`);

  it.each([
    ["a declared effect's ok", "persist.ok(_, _)", "persist.ok"],
    ["a declared effect's err", "persist.err(_, _)", "persist.err"],
    ["a standard effect's outcome", "toast.ok(_, _)", "toast.ok"],
    ["a ui event, which names no effect", "ui.click(B)", "ui.click"],
    ["a route event, which names no effect", 'route.error("/")', 'route.error("/")'],
    [
      "a route event written without its pattern, which names no effect either",
      'route.enter("/")',
      "route.enter",
    ],
  ])("accepts %s, in a test of a reducer that runs on it", (_, trigger, type) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, `type: ${type}`))).toEqual([]);
  });

  it.each([
    ["a misspelt effect", "presist.err", "presist"],
    ["a capitalised name no effect has", "Persist.err", "Persist"],
    ["a fn, which is no effect", "double.ok", "double"],
  ])("reports %s at its name, as on=<effect>.err does", (_, type, name) => {
    expect(pointedErrorsOf(failedOn(type))).toEqual([
      {
        code: "E0104",
        message: `Reference to undefined effect "${name}"`,
        text: `${type}}}`,
      },
    ]);
  });

  it.each([
    ["a declared effect", "persist"],
    ["a standard effect", "toast"],
  ])("reports an outcome %s does not have, naming the two it has", (_, effect) => {
    expect(pointedErrorsOf(failedOn(`${effect}.done`))).toEqual([
      {
        code: "E0108",
        message: `Effect "${effect}" has no outcome "done": its result is ${effect}.ok or ${effect}.err`,
        text: `${effect}.done}}`,
      },
    ]);
  });

  it("reports an undefined effect in a property-test's event too", () => {
    const src = property(
      "{n: Int}",
      "{slots: {count: n}, event: {type: presist.ok}}",
      "run-reducer(inc).slots.count == n + 1",
    );
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0104",
        message: 'Reference to undefined effect "presist"',
        text: "presist.ok}}",
      },
    ]);
  });
});

describe("a test's event `type` is read as the trigger grammar reads it", () => {
  /** A reducer-test of `inc` given the event `{<event>}`. */
  const incOn = (event: string) => reducerTest(`{slots: {count: 0}, event: {${event}}}`, EXPECT);

  /** A program whose one reducer waits on `on=<trigger>`. */
  const triggeredBy = (trigger: string) =>
    `slot count : Int = 0\nreducer r on=${trigger} do= count := count + 1\n`;

  it.each([
    ["an app lifecycle event", "app.error", "type: app.error"],
    ["an app lifecycle event with a hyphen in its name", "app.http-401", "type: app.http-401"],
    ["a tile lifecycle event", "tile.mount(B)", "type: tile.mount(B)"],
    ["a tile lifecycle event written without its tile", "tile.unmount(B)", "type: tile.unmount"],
    ["a route event", 'route.leave("/")', 'type: route.leave("/")'],
    ["a timer, named by its target", "timer(2s, name=refresh)", "type: timer, target: refresh"],
    ["a ui event, aimed by its target", "ui.hover(B)", "type: ui.hover, target: B"],
    ["an effect outcome", "persist.ok(_, _)", "type: persist.ok"],
  ])("accepts %s, in a test of a reducer that runs on it", (_, trigger, event) => {
    expect(pointedParseErrorOf(reducerTestOn(trigger, event))).toBeUndefined();
    expect(pointedErrorsOf(reducerTestOn(trigger, event))).toEqual([]);
  });

  it.each([
    ["a ui event", "ui.clik", "ui.clik(B)", 'Unknown ui event "clik"'],
    ["an app event", "app.strat", "app.strat", 'Unknown app lifecycle event "app.strat"'],
    ["a tile event", "tile.mout(B)", "tile.mout(B)", 'Unknown tile lifecycle event "tile.mout"'],
    [
      "a route event",
      'route.entr("/")',
      'route.entr("/")',
      'Unknown route lifecycle event "route.entr"',
    ],
  ])("refuses %s the trigger grammar does not have, as on= refuses it", (_, type, trigger, message) => {
    expect(pointedParseErrorOf(incOn(`type: ${type}`))).toEqual({ message, text: `${type}}}` });
    expect(pointedParseErrorOf(triggeredBy(trigger))?.message).toBe(message);
  });

  it.each([
    ["a ui event's tile", "ui.click(B)", "ui.click", " and name the tile with `target`"],
    ["an effect outcome's binds", "persist.err($e, _)", "persist.err", ""],
    ["a timer's interval", "timer(1s)", "timer", ""],
    ["an app event's empty argument list", "app.start()", "app.start", ""],
  ])("refuses %s, which the test does not write in `type`", (_, type, event, hint) => {
    expect(pointedParseErrorOf(incOn(`type: ${type}`))).toEqual({
      message: `\`type\` names the event alone, without the trigger's arguments: write \`type: ${event}\`${hint}`,
      text: `${type.slice(event.length)}}}`,
    });
  });

  it("reads an app event in a property-test's event too", () => {
    const src = property("{n: Int}", "{slots: {count: n}, event: {type: app.error}}", "true");
    expect(pointedParseErrorOf(src)).toBeUndefined();
  });

  it("refuses an unknown ui event in a property-test's event too", () => {
    const src = property("{n: Int}", "{slots: {count: n}, event: {type: ui.clik}}", "true");
    expect(pointedParseErrorOf(src)).toEqual({
      message: 'Unknown ui event "clik"',
      text: "ui.clik}}",
    });
  });

  it("reports the tile a tile lifecycle event names when the program has none of that name", () => {
    expect(pointedErrorsOf(incOn("type: tile.mount(Nope)"))).toEqual([
      { code: "E0105", message: 'Reference to undefined tile "Nope"', text: "Nope)}}" },
    ]);
  });

  it.each([
    ["tile.mount", "text"],
    ["tile.unmount", "spinner"],
  ])("reports a built-in tile in %s, which its trigger refuses too", (event, tile) => {
    expect(pointedErrorsOf(incOn(`type: ${event}(${tile})`))).toEqual([
      {
        code: "E0105",
        message: `${event}(…) names "${tile}", a built-in tile — a tile lifecycle event can only name a tile the program defines`,
        text: `${tile})}}`,
      },
    ]);
    expect(errorCodesOf(triggeredBy(`${event}(${tile})`))).toContain("E0211");
  });

  it("lets a ui event's `target` name a built-in tile", () => {
    const given = "{slots: {count: n}, event: {type: ui.click, target: button}}";
    expect(pointedErrorsOf(property("{n: Int}", given, "true"))).toEqual([]);
  });

  /** What a `type` that names no event is refused with, at its first token. */
  const NAMES_NO_EVENT =
    "`type` names an event as a trigger does: `ui.<kind>` with the tile as `target`, `timer` " +
    "with the timer as `target`, `<effect>.ok` or `<effect>.err`, `app.<event>`, " +
    '`tile.<event>(<tile>)` or `route.<event>("<pattern>")`';

  it.each([
    ["a ui event's kind without `ui.`", "click, target: B"],
    ["a capitalised name", "Click, target: B"],
    ["an effect's name without its outcome", "persist"],
    ["a head without its event", "app"],
    ["a name under `timer`", "timer.tick, target: countdown"],
    ["a parenthesised event", "(ui.clik), target: B"],
    ["a text", '"ui.click", target: B'],
    ["a list", "[x], target: B"],
    ["a number", "1"],
  ])("refuses %s, which names no event, at its first token", (_, event) => {
    expect(pointedParseErrorOf(incOn(`type: ${event}`))).toEqual({
      message: NAMES_NO_EVENT,
      text: `${event}}}`,
    });
  });

  it("refuses a name that names no event in a property-test's event too", () => {
    const src = property("{n: Int}", "{slots: {count: n}, event: {type: click}}", "true");
    expect(pointedParseErrorOf(src)).toEqual({ message: NAMES_NO_EVENT, text: "click}}" });
  });

  it.each([
    ["alone", "type"],
    ["before a target", "type, target: B"],
    ["after a target", "target: B, type"],
  ])("refuses the shorthand `type` %s, whose value is the name `type`, at the key", (_, event) => {
    const text = `${event.slice(event.indexOf("type"))}}}`;
    expect(pointedParseErrorOf(incOn(event))).toEqual({ message: NAMES_NO_EVENT, text });
    const src = property("{n: Int}", `{slots: {count: n}, event: {${event}}}`, "true");
    expect(pointedParseErrorOf(src)).toEqual({ message: NAMES_NO_EVENT, text });
  });

  it.each([
    ["a record inside the event", incOn("type: ui.click, target: B, el: {type: count}")],
    [
      "a record in another section",
      withTest(`    tile-test Greeting
        given  = {slots: {}, in: {type: label}}
        expect = heading("Hi, ")`),
    ],
  ])("reads `type` as an event only in the event itself, not in %s", (_, src) => {
    // There `type` is a record's field, and `count` or `label` the slot of that name.
    expect(pointedParseErrorOf(src)).toBeUndefined();
  });

  it.each([
    ["`null`, which is no value anywhere", "type: null, target: B", "E0235"],
    ["a wildcard, which a `given` never holds", "type: <any-id>, target: B", "E0109"],
  ])("reads %s as it reads it anywhere", (_, event, code) => {
    expect(codesOf(incOn(event))).toEqual([code]);
  });
});

describe("a standard effect is an effect", () => {
  it("accepts one in `expect.effects`, in both spellings", () => {
    const src = withTest(`    reducer-test note
        given  = {slots: {count: 0}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 0}, effects: [toast]}`);
    expect(codesOf(src)).toEqual([]);
    expect(codesOf(src.replace("[toast]", '[toast({kind: "info", text: "hi"})]'))).toEqual([]);
  });

  it("holds the expected argument to the standard effect's in=", () => {
    const src = withTest(`    reducer-test note
        given  = {slots: {count: 0}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 0}, effects: [toast({message: "hi", tone: "info"})]}`);
    expect(codesOf(src).sort()).toEqual(["E0214", "E0214", "E0215", "E0215"]);
    // The fields the reducer may leave out, the expectation may too.
    expect(
      codesOf(src.replace('{message: "hi", tone: "info"}', '{kind: "info", text: "hi"}')),
    ).toEqual([]);
  });

  it("still reports a name that is neither", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: 1}, effects: [tost]}`))).toEqual(["E0104"]);
  });
});

describe("`run-reducer` is a callee only a property-test invariant has", () => {
  it("reports it in a `given`", () => {
    const given = `{slots: {count: run-reducer(inc).slots.count}, event: {type: ui.click, target: B}}`;
    expect(codesOf(reducerTest(given, EXPECT))).toEqual(["E0116"]);
  });

  it("reports it in an `expect`", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: run-reducer(inc).slots.count}}`))).toEqual([
      "E0116",
    ]);
  });

  it("reports the chained spelling too", () => {
    const given = `{slots: {count: run-reducer(inc).run-reducer(inc).slots.count}, event: {type: ui.click, target: B}}`;
    expect(codesOf(reducerTest(given, EXPECT))).toEqual(["E0116", "E0116"]);
  });

  it("says the position is wrong rather than the name", () => {
    const given = `{slots: {count: run-reducer(inc).slots.count}, event: {type: ui.click, target: B}}`;
    const [err] = checkSource(reducerTest(given, EXPECT));
    expect(err?.message).toBe('Call to "run-reducer" outside a property-test invariant');
  });

  it("counts its argument, and refuses one that is not a name", () => {
    const inv = (call: string) => property("{n: Int}", "{slots: {count: n}}", `${call} == n`);
    expect(codesOf(inv("run-reducer(inc, dec).slots.count"))).toEqual(["E0213"]);
    expect(codesOf(inv("run-reducer().slots.count"))).toEqual(["E0213"]);
    const [err] = checkSource(inv('run-reducer("inc").slots.count'));
    expect(err?.code).toBe("E0102");
    expect(err?.message).toBe("run-reducer expects a reducer name");
  });
});

describe("a wildcard is reported wherever it is written", () => {
  it("reports one in a property-test invariant", () => {
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "<slots.count> == n"))).toEqual([
      "E0109",
    ]);
  });

  it("reports one in an episode-test `expect`", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: {count: <slots.count>}, no-panics: true}`);
    expect(codesOf(src)).toEqual(["E0109"]);
  });
});

describe("a shape whose fallback is an assertion of its own", () => {
  it("reports `expect.effects` that is not a list", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: 1}, effects: persist(count)}`))).toEqual([
      "E0713",
    ]);
  });

  it("reports a reducer-test mock that is not an outcome", () => {
    const mock = (v: string) =>
      reducerTest(
        `{slots: {count: 0}, event: {type: ui.click, target: B}, mocks: {persist: ${v}}}`,
        EXPECT,
      );
    expect(codesOf(mock("fail(1)"))).toEqual(["E0713"]);
    expect(codesOf(mock("delay(10, boom(1))"))).toEqual(["E0713"]);
    expect(codesOf(mock("nope"))).toEqual(["E0713"]);
    // `from-log` / `ignore` belong to an episode-test's vocabulary only.
    expect(codesOf(mock("from-log"))).toEqual(["E0713"]);
  });

  it("keeps the episode-test vocabulary where it is", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {persist: ignore}
        expect = {slots-equal: from-log, no-panics: true}`);
    expect(codesOf(src)).toEqual([]);
    expect(codesOf(src.replace("ignore", "fail(1)"))).toEqual(["E0712"]);
  });
});

describe("a qualifier is spelled the way codegen matches one", () => {
  it("leaves a hyphenated name to E0116", () => {
    const src = withTest(`    reducer-test inc
        given  = {slots: {label: Othe-Id.fresh()}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 1}, effects: []}`);
    expect(codesOf(src)).toEqual(["E0116"]);
  });

  it("still reports one that is spelled as a qualifier", () => {
    const src = withTest(`    reducer-test inc
        given  = {slots: {label: OtherId.fresh()}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 1}, effects: []}`);
    expect(codesOf(src)).toEqual(["E0117"]);
  });
});

describe("a section name is one the test kind accepts", () => {
  const message = (src: string): string | undefined =>
    checkSource(src).find((e) => e.code === "E0714")?.message;
  const sectionError = (src: string) =>
    defined(
      checkSource(src).find((e) => e.code === "E0714"),
      "an E0714 diagnostic",
    );

  it("reports a `given` section a reducer-test does not have", () => {
    expect(
      codesOf(reducerTest(`{slot: {count: 41}, event: {type: ui.click, target: B}}`, EXPECT)),
    ).toEqual(["E0714"]);
  });

  it("names the section it would have been, and the set it came from", () => {
    const src = reducerTest(`{slot: {count: 41}, event: {type: ui.click, target: B}}`, EXPECT);
    expect(message(src)).toBe(
      'Unknown section "slot" in a reducer-test `given` — did you mean "slots"? ' +
        "(accepted: slots, event, mocks)",
    );
  });

  it("reports it at the key, not at the record that holds it", () => {
    // The repair is a one-token rewrite, so the position has to be the token.
    const src = reducerTest(`{slot: {count: 41}, event: {type: ui.click, target: B}}`, EXPECT);
    const pos = sectionError(src).pos;
    const line = defined(src.split("\n")[pos.line - 1], `line ${pos.line} of the source`);
    expect(line.slice(pos.col - 1)).toMatch(/^slot:/);
  });

  it("offers no suggestion for a name that is close to none of them", () => {
    const src = reducerTest(`{initial: {count: 41}, event: {type: ui.click, target: B}}`, EXPECT);
    expect(message(src)).toBe(
      'Unknown section "initial" in a reducer-test `given` (accepted: slots, event, mocks)',
    );
  });

  it("does not let the two-letter `in` claim every tile-test key that starts with it", () => {
    const src = withTest(`    tile-test Greeting
        given  = {initial: {}, in: "Ada"}
        expect = heading("Hi, Ada")`);
    expect(message(src)).toBe(
      'Unknown section "initial" in a tile-test `given` (accepted: slots, in)',
    );
  });

  it("offers nothing when two accepted names are equally close", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {no: true, slots-equal: from-log}`);
    expect(message(src)).toBe(
      'Unknown section "no" in an episode-test `expect` ' +
        "(accepted: slots-equal, no-panics, no-errors)",
    );
  });

  it("says so when the name belongs to the test's other clause", () => {
    const given = `{slots: {count: 0}, event: {type: ui.click, target: B}, effects: []}`;
    expect(message(reducerTest(given, EXPECT))).toBe(
      'Unknown section "effects" in a reducer-test `given` — "effects" is an `expect` section ' +
        "(accepted: slots, event, mocks)",
    );
  });

  it.each([
    { given: "{slot: {count: 41}}", nearest: ["slots"] },
    {
      given: "{evnt: {type: ui.click, target: B}, slot: {count: 41}}",
      nearest: ["event", "slots"],
    },
    { given: "{initial: {count: 41}}", nearest: [undefined] },
    { given: "{effects: []}", nearest: [undefined] },
    { given: "{slot: {count: 41}, slots: {count: 0}}", nearest: [undefined] },
    { given: "{slot: {count: 41}, slotz: {count: 0}}", nearest: [undefined, undefined] },
    { given: "{no-event: {type: ui.click, target: B}}", nearest: [undefined] },
  ])("carries the section each key of $given can be renamed to", ({ given, nearest }) => {
    const unknown = checkSource(reducerTest(given, EXPECT)).filter((e) => e.code === "E0714");
    expect(unknown.map((e) => e.nearestSection)).toEqual(nearest);
  });

  it.each([
    { expected: '{panics: "boom"}', nearest: ["panic"] },
    { expected: '{slots: {count: 1}, panics: "boom"}', nearest: [undefined] },
    { expected: '{panic: "boom", slot: {count: 1}}', nearest: [undefined] },
    { expected: '{slot: {count: 1}, panics: "boom"}', nearest: [undefined, undefined] },
    { expected: "{slots-not: {count: 0}, effects: []}", nearest: [undefined] },
    { expected: "{slots: {count: 1}, no-effects: []}", nearest: [undefined] },
    { expected: "{slots: {count: 1}, eff: []}", nearest: ["effects"] },
  ])("carries the section each key of $expected can be renamed to", ({ expected, nearest }) => {
    const unknown = checkSource(reducerTest(GIVEN, expected)).filter((e) => e.code === "E0714");
    expect(unknown.map((e) => e.nearestSection)).toEqual(nearest);
  });

  it("still suggests a section to a key that only begins with its name", () => {
    const src = reducerTest(GIVEN, "{slots-not: {count: 0}, effects: []}");
    expect(message(src)).toBe(
      'Unknown section "slots-not" in a reducer-test `expect` — did you mean "slots"? ' +
        "(accepted: slots, effects, panic)",
    );
  });

  it("reports an `expect` section a reducer-test does not have", () => {
    expect(codesOf(reducerTest(GIVEN, `{slots: {count: 1}, effect: []}`))).toEqual(["E0714"]);
    expect(codesOf(reducerTest(GIVEN, `{panics: "boom"}`))).toEqual(["E0714"]);
  });

  it("reports one in a tile-test's `given`", () => {
    const src = withTest(`    tile-test Greeting
        given  = {slots: {}, input: "Ada"}
        expect = heading("Hi, Ada")`);
    expect(codesOf(src)).toEqual(["E0714"]);
  });

  it("reports one in a property-test's `given`", () => {
    expect(codesOf(property("{n: Int}", "{slot: {count: n}}", "double(n) == n * 2"))).toEqual([
      "E0714",
    ]);
  });

  it("reports one in an episode-test's `expect`", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-eq: from-log, no-panics: true}`);
    expect(codesOf(src)).toEqual(["E0714"]);
    expect(message(src)).toBe(
      'Unknown section "slots-eq" in an episode-test `expect` — did you mean "slots-equal"? ' +
        "(accepted: slots-equal, no-panics, no-errors)",
    );
  });

  it("resolves no name inside the section it dropped", () => {
    expect(codesOf(reducerTest(`{slot: {conut: doubel(1)}}`, EXPECT))).toEqual(["E0714"]);
  });

  it("still reports what is wrong wherever it is written", () => {
    expect(codesOf(reducerTest(`{slot: {count: <any-id>}}`, EXPECT))).toEqual(["E0714", "E0109"]);
    expect(codesOf(reducerTest(GIVEN, `{slotz: {count: <slots.conut>}, effects: []}`))).toEqual([
      "E0714",
      "E0103",
    ]);
  });

  it("accepts every section each kind does have", () => {
    const mocked = `{slots: {count: 0}, event: {type: ui.click, target: B}, mocks: {persist: err("x")}}`;
    expect(codesOf(reducerTest(mocked, EXPECT))).toEqual([]);
    expect(codesOf(reducerTest(GIVEN, `{panic: "boom"}`))).toEqual([]);
    expect(codesOf(property("{n: Int}", "{slots: {count: n}}", "double(n) == n * 2"))).toEqual([]);
    const tile = withTest(`    tile-test Greeting
        given  = {slots: {}, in: "Ada"}
        expect = heading("Hi, Ada")`);
    expect(codesOf(tile)).toEqual([]);
    const episode = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slots-equal: from-log, no-panics: true, no-errors: true}`);
    expect(codesOf(episode)).toEqual([]);
  });

  it("reports the camelCase spellings the lowering used to read", () => {
    const src = withTest(`    episode-test
        load   = "nope.jsonl"
        mocks  = {}
        expect = {slotsEqual: from-log, noPanics: true}`);
    expect(codesOf(src)).toEqual(["E0714", "E0714"]);
  });
});
