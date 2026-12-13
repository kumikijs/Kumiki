import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";
import { testResultsOf } from "./helpers/module.ts";

// Each reducer writes the route it is handed into `got`, as `<path> <pattern> <params.id>`.
const READ = `$route.path + " " + $route.pattern + " " + $route.params.get-or("id", "-")`;

const PROGRAM = `slot got : Text = "none"
reducer onEnter on=route.enter("/items/:id") do= got := ${READ}
reducer onLeave on=route.leave("/items/:id") do= got := ${READ}
reducer onError on=route.error("/items/:id") do= got := ${READ}
tile Home = text(got)
app R
  caps = []
  routes = {"/" -> Home, "/items/:id" -> Home, "/404" -> Home}
  init = []
`;

const SEEDS: [string, string, string][] = [
  ["no route", "", "/ / -"],
  [
    "a whole route",
    `, route: {path: "/items/7", pattern: "/items/:id", params: {"id": "7"}, query: {}, hash: None}`,
    "/items/7 /items/:id 7",
  ],
  [
    "a route in part",
    `, route: {path: "/items/7", pattern: "/items/:id"}`,
    "/items/7 /items/:id -",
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
        invariant = run-reducer(onEnter).run-reducer(onLeave).slots.got == "/items/7 /items/:id -"
`;
    expect(pointedErrorsOf(src)).toEqual([]);
    expect(await testResultsOf(src)).toEqual([expect.objectContaining({ name: "t", pass: true })]);
  });
});
