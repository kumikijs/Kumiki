import { describe, expect, it } from "vitest";
import { RUNTIME_HELPERS } from "../src/codegen/runtime-helpers.ts";

type Row = { at: string; shown: string };
type Node = {
  kind: string;
  key?: string;
  alike?: string;
  row?: Row;
  place?: string;
  text?: string;
};
type Tree = Node | null | undefined | Tree[];

const { _wk, _lk, _place, _children, _childrenByPlace, _named } = new Function(
  `${RUNTIME_HELPERS}\nreturn { _wk, _lk, _place, _children, _childrenByPlace, _named };`,
)() as {
  _wk: (node: Tree, key: unknown) => Tree;
  _lk: (node: Tree, mark: { key: string; alike?: string; row?: Row }) => Tree;
  _place: (nodes: Tree, place: number) => Tree;
  _children: (...xs: Tree[]) => Node[];
  _childrenByPlace: (container: string, ...xs: Tree[]) => Node[];
  _named: (node: Tree, name: string) => Tree;
};

const t = (text: string): Node => ({ kind: "text", text });
const keys = (tree: Tree): unknown[] => (tree as Node[]).map((n) => n.key);

/** `column(for x1 in xs … for xn in xs text(…))`, wrapped as the codegen wraps it. */
function nestedFors(loopKeys: string[]): Node[] {
  const list = (d: number): Tree => {
    const key = loopKeys[d] as string;
    return [d === loopKeys.length - 1 ? _wk(t("leaf"), key) : _wk(list(d + 1), key)];
  };
  return _children(list(0));
}

/** `column(L1)` for `tile Li = for x in xs L(i+1)`, wrapped as the codegen wraps it. */
function forChain(loopKeys: string[]): Node[] {
  const body = (d: number): Tree => {
    const key = loopKeys[d] as string;
    return [
      d === loopKeys.length - 1 ? _wk(t("leaf"), key) : _wk(_named(body(d + 1), `L${d + 2}`), key),
    ];
  };
  return _children(_named(body(0), "L1"));
}

// Each shown value holds a quote, so the expected key holds it escaped exactly once.
const loopKeysOf = (count: number): string[] =>
  Array.from({ length: count }, (_, d) => `Page_${d}|1|"${d}"`);

describe("_children", () => {
  it("flattens nested lists to their nodes, in order, however deep", () => {
    expect(_children(t("a"), [t("b"), [t("c"), [t("d")]]], t("e")).map((n) => n.text)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
  });

  it("drops null and undefined entries at any depth", () => {
    expect(_children(null, [undefined, t("a"), [null]], undefined).map((n) => n.text)).toEqual([
      "a",
    ]);
  });
});

describe("_childrenByPlace", () => {
  it("names each child that is no list by its container and which child there it is", () => {
    const row = { ...t("x"), key: "x" };
    const placed = _childrenByPlace("App.2", t("a"), null, [row], t("b"));
    expect(placed.map((n) => n.place)).toEqual(["App.2.0", undefined, "App.2.3"]);
  });
});

describe("_wk", () => {
  it("stamps the key on a single node", () => {
    expect(_wk(t("a"), "k")).toEqual({ kind: "text", text: "a", key: "k" });
  });

  it("refuses a null, undefined or empty key", () => {
    for (const bad of [null, undefined, ""]) {
      expect(() => _wk(t("a"), bad)).toThrow(/TileNode.key must be a non-empty string/);
    }
  });

  it("pairs the key with each node's own key", () => {
    expect(
      keys(
        _wk(
          [
            { ...t("a"), key: "a" },
            { ...t("b"), key: "b" },
          ],
          "k",
        ),
      ),
    ).toEqual(['["k","a"]', '["k","b"]']);
  });

  it("gives a node in a nested list its own key, not the nested list's position", () => {
    const tree = [
      [
        { ...t("x1"), key: "x1" },
        { ...t("x2"), key: "x2" },
      ],
      [{ ...t("y1"), key: "y1" }],
    ];
    expect(keys(_wk(tree, "k"))).toEqual(['["k","x1"]', '["k","x2"]', '["k","y1"]']);
  });

  it("falls back to the position in the flattened list only for a node with no key", () => {
    const tree = [[t("a"), { ...t("b"), key: "b" }], [t("c")]];
    expect(keys(_wk(tree, "k"))).toEqual(['["k",0]', '["k","b"]', '["k",2]']);
  });

  it('keeps a key of the string "0" apart from position 0', () => {
    const [first, second] = keys(_wk([t("a"), { ...t("b"), key: "0" }], "k"));
    expect(first).toBe('["k",0]');
    expect(second).toBe('["k","0"]');
    expect(first).not.toBe(second);
  });

  it('keeps a key of the string "0" apart from position 0 one level down', () => {
    const inner = _wk([t("a"), { ...t("b"), key: "0" }], "in");
    expect(keys(_wk([inner], "out"))).toEqual(['["out","in",0]', '["out","in","0"]']);
  });

  it("composes the keys of a for nested in a for, as the codegen wraps each outer iteration", () => {
    const inner = (outer: string) =>
      _wk(
        ["1", "2"].map((i) => _wk(t(`${outer}-${i}`), i)),
        outer,
      );
    const all = _children(["a", "b"].map(inner));
    const ks = all.map((n) => n.key);
    expect(ks).toEqual(['["a","1"]', '["a","2"]', '["b","1"]', '["b","2"]']);
    expect(new Set(ks).size).toBe(ks.length);
  });

  it("drops a null entry of a list rather than keying it", () => {
    expect(keys(_wk([null, { ...t("a"), key: "a" }], "k"))).toEqual(['["k","a"]']);
  });
});

describe("_lk", () => {
  const identity = (tree: Tree): unknown =>
    (tree as Node[]).map(({ key, alike }) => ({ key, alike }));

  /** The mark of the `n`th element showing `shown` in `loop`, and of one that shows only a part. */
  const mark = (loop: string, n: number, shown: unknown) => ({
    key: `${loop}|${n}|${shown}`,
    alike: `${loop}||${shown}`,
  });
  const partial = (loop: string, n: number) => ({ key: `${loop}|${n}|` });

  it("gives a node the key and the `alike` of its element", () => {
    expect([_lk(t("a"), mark("App_0", 2, 7)), _lk(t("b"), partial("App_0", 2))]).toEqual([
      { kind: "text", text: "a", key: "App_0|2|7", alike: "App_0||7" },
      { kind: "text", text: "b", key: "App_0|2|", alike: undefined },
    ]);
  });

  it("keeps the key of an element that shows only a part when it composes `alike`", () => {
    const inner = [_lk(t("a"), mark("App_1", 1, "milk"))];
    expect(identity(_lk(inner, partial("App_0", 2)))).toEqual([
      { key: '["App_0|2|","App_1|1|milk"]', alike: '["App_0|2|","App_1||milk"]' },
    ]);
  });

  it("composes `alike` as it composes the key, through each list", () => {
    const inner = [_lk(t("a"), mark("App_1", 2, 5)), { ...t("b"), key: "own" }, t("c")];
    expect(identity(_lk(inner, mark("App_0", 3, 7)))).toEqual([
      { key: '["App_0|3|7","App_1|2|5"]', alike: '["App_0||7","App_1||5"]' },
      { key: '["App_0|3|7","own"]', alike: '["App_0||7","own"]' },
      { key: '["App_0|3|7",2]', alike: '["App_0||7",2]' },
    ]);
    expect(identity(_wk(inner, "k"))).toEqual([
      { key: '["k","App_1|2|5"]', alike: '["k","App_1||5"]' },
      { key: '["k","own"]', alike: undefined },
      { key: '["k",2]', alike: undefined },
    ]);
    expect(identity(_place([inner[0] as Tree], 4))).toEqual([
      { key: '[4,"App_1|2|5"]', alike: '[4,"App_1||5"]' },
    ]);
  });

  it("composes which row a node is, and what is shown of it, through each list", () => {
    const at = (loop: string, i: number, shown: string) => ({
      key: `${loop}|1|${shown}`,
      row: { at: `${loop}|${i}`, shown: `${loop}||${shown}` },
    });
    const rows = (tree: Tree): unknown => (tree as Node[]).map((n) => n.row);
    const inner = [_lk(t("a"), at("App_1", 2, "")), { ...t("b"), key: "own" }];
    expect(rows(_lk(inner, at("App_0", 3, "x")))).toEqual([
      { at: '["App_0|3","App_1|2"]', shown: '["App_0|1|x","App_1||"]' },
      undefined,
    ]);
    expect(rows(_place([inner[0] as Tree], 4))).toEqual([
      { at: '[4,"App_1|2"]', shown: '[4,"App_1||"]' },
    ]);
  });

  it("drops the mark of a node an author's key names", () => {
    expect(_wk(_lk(t("a"), mark("App_0", 1, 7)), "k")).toEqual({
      kind: "text",
      text: "a",
      key: "k",
    });
  });
});

describe("_wk at depth", () => {
  it("keys a node of twenty nested fors by the array of their twenty keys", () => {
    const loopKeys = loopKeysOf(20);
    const nodes = nestedFors(loopKeys);
    expect(nodes).toHaveLength(1);
    const [leaf] = nodes;
    // The length first: a key that doubles per level is megabytes long, and
    // comparing it as a string would print all of it.
    expect(leaf?.key?.length).toBe(JSON.stringify(loopKeys).length);
    expect(leaf?.key).toBe(JSON.stringify(loopKeys));
  });

  it("keys a node of a chain of twenty for-bodied tiles the same way", () => {
    const loopKeys = loopKeysOf(20);
    const nodes = forChain(loopKeys);
    expect(nodes).toHaveLength(1);
    const [leaf] = nodes;
    expect(leaf?.key?.length).toBe(JSON.stringify(loopKeys).length);
    expect(leaf?.key).toBe(JSON.stringify(loopKeys));
    expect(leaf?.text).toBe("leaf");
  });

  it("keys two keyless nodes twenty lists deep by the lists' keys and their positions", () => {
    const loopKeys = loopKeysOf(20);
    const list = (d: number): Tree =>
      _wk(d === loopKeys.length - 1 ? [t("first"), t("second")] : [list(d + 1)], loopKeys[d]);
    expect(keys(_children(list(0)))).toEqual([
      JSON.stringify([...loopKeys, 0]),
      JSON.stringify([...loopKeys, 1]),
    ]);
  });

  it("keys a node 256 fors deep in one element per for", () => {
    // 256 levels: as deep as the parser lets one definition nest, and a chain as long.
    const loopKeys = loopKeysOf(256);
    for (const tree of [nestedFors(loopKeys), forChain(loopKeys)]) {
      expect(tree.map((n) => n.key)).toEqual([JSON.stringify(loopKeys)]);
    }
  });

  it("keys every node of a nest with two elements at each level apart, by its own path", () => {
    // `for a in ["0", "1"] for b in ["0", "1"] for c in … for d in … text(…)`.
    const level = (path: string[], depth: number): Tree =>
      ["0", "1"].map((i) => {
        const key = `L${depth}|1|${i}`;
        return depth === 3
          ? _wk({ ...t([...path, key].join(" ")), path: [...path, key] } as Node, key)
          : _wk(level([...path, key], depth + 1), key);
      });
    const nodes = _children(level([], 0));
    expect(nodes).toHaveLength(16);
    for (const n of nodes) {
      expect(n.key).toBe(JSON.stringify((n as Node & { path: string[] }).path));
    }
    expect(new Set(nodes.map((n) => n.key)).size).toBe(16);
  });

  it("extends a node's key only when it is an array of two or more, as JSON.stringify writes it", () => {
    // Each sibling's own key next to the one it would collide with if it were
    // read back as an array: a spelling JSON.stringify does not write next to
    // the one it does, a one-element array next to its element, and `[0]`
    // next to position 0.
    const own = (key: string): Node => ({ ...t(key), key });
    const tree = [
      t("no key"),
      own("[0]"),
      own('["a","b"]'),
      own('[ "a", "b" ]'),
      own('["a"]'),
      own("a"),
      own("[not json"),
    ];
    const ks = keys(_wk(tree, "k"));
    expect(ks).toEqual([
      '["k",0]',
      '["k","[0]"]',
      '["k","a","b"]',
      '["k","[ \\"a\\", \\"b\\" ]"]',
      '["k","[\\"a\\"]"]',
      '["k","a"]',
      '["k","[not json"]',
    ]);
    expect(new Set(ks).size).toBe(ks.length);
  });
});
