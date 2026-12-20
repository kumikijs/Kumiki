import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { testResultsOf } from "./helpers/module.ts";

// Each route reducer writes the route it is handed into `got`, as
// `<path> <pattern> <params.id> <hash's tag> <hash>`. The hash is a field only completing a route
// fills, and its tag shows as nothing where the field is missing.
const READ = [
  "$route.path",
  "$route.pattern",
  `$route.params.get-or("id", "-")`,
  "$route.hash.show",
  `$route.hash.get-or("-")`,
].join(` + " " + `);

const PROGRAM = `slot got : Text = "none"
reducer onEnter on=route.enter("/items/:id") do= got := ${READ}
reducer onLeave on=route.leave("/items/:id") do= got := ${READ}
reducer onError on=route.error("/items/:id") do= got := ${READ}
reducer warm on=ui.click(Go) do= got := if $route.path == "/items/7" then "seeded" else "none"
tile Go = button(text="go")
tile Home = column(text(got), link("go", to="/items/7", prefetch=warm))
app R
  caps = []
  routes = {"/" -> Home, "/items/:id" -> Home, "/404" -> Home}
  init = []
`;

const SEEDS: [string, string, string][] = [
  ["no route", "", "/ / - None -"],
  [
    "a whole route",
    `, route: {path: "/items/7", pattern: "/items/:id", params: {"id": "7"}, query: {}, hash: Some("top")}`,
    "/items/7 /items/:id 7 Some top",
  ],
  [
    "a route in part",
    `, route: {path: "/items/7", pattern: "/items/:id"}`,
    "/items/7 /items/:id - None -",
  ],
];

const TARGETS = ["onEnter", "onLeave", "onError"];

const FLOWS: [string, string][] = [
  ["with no mocks", ""],
  ["beside mocks", ", mocks: {}"],
];

describe("a route reducer's $route in a reducer-test is the route the test seeds", () => {
  it.each(
    TARGETS.flatMap((target) =>
      FLOWS.flatMap(([flow, mocks]) =>
        SEEDS.map(([seeded, route, got]) => ({ target, flow, mocks, seeded, route, got })),
      ),
    ),
  )("$target, seeded with $seeded, $flow, reads $got", async ({ target, mocks, route, got }) => {
    const src = `${PROGRAM}test t =
    reducer-test ${target}
        given  = {slots: {got: "seed"${route}}, event: {}${mocks}}
        expect = {slots: {got: "${got}"}, effects: []}
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});

describe("a route reducer's $route in a property-test is the route the state holds", () => {
  it.each(
    TARGETS.flatMap((target) =>
      SEEDS.map(([seeded, route, got]) => ({ target, seeded, route, got })),
    ),
  )("run-reducer($target), seeded with $seeded, reads $got", async ({ target, route, got }) => {
    const src = `${PROGRAM}test t =
    property-test
        for-all   = {n: Int}
        given     = {slots: {got: "seed"${route}}, event: {}}
        invariant = run-reducer(${target}).slots.got == "${got}"
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });

  it("reads the route a chained step carries on", async () => {
    const src = `${PROGRAM}test t =
    property-test
        for-all   = {n: Int}
        given     = {slots: {route: {path: "/items/7", pattern: "/items/:id"}}, event: {}}
        invariant = run-reducer(onEnter).run-reducer(onLeave).slots.got == "/items/7 /items/:id - None -"
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});

// A prefetch target may read `$route`, but a test fires it on its own trigger, as a running app does
// whenever the prefetch is not what fires it, so it reads none whatever route the test seeds.
const SEEDED_ROUTE = `route: {path: "/items/7", pattern: "/items/:id"}`;

describe("a prefetch target on its own trigger reads no $route in a test", () => {
  it.each([
    [
      "a reducer-test",
      `reducer-test warm
        given  = {slots: {got: "seed", ${SEEDED_ROUTE}}, event: {}}
        expect = {slots: {got: "none"}, effects: []}`,
    ],
    [
      "a reducer-test beside mocks",
      `reducer-test warm
        given  = {slots: {got: "seed", ${SEEDED_ROUTE}}, event: {}, mocks: {}}
        expect = {slots: {got: "none"}, effects: []}`,
    ],
    [
      "run-reducer",
      `property-test
        for-all   = {n: Int}
        given     = {slots: {got: "seed", ${SEEDED_ROUTE}}, event: {}}
        invariant = run-reducer(warm).slots.got == "none"`,
    ],
  ])("in %s", async (_, body) => {
    const src = `${PROGRAM}test t =
    ${body}
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});
