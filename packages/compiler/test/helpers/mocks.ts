/** Where a test's mock of one effect is written, each taking the mock and giving the program. */
export type MockPlaces = {
  /** A `reducer-test` whose `given.mocks` maps the effect to the mock. */
  inReducerTest: (mock: string) => string;
  /** An `episode-test` whose `mocks` maps the effect to the mock. */
  inEpisodeTest: (mock: string) => string;
};

/** The program around a test of a reducer that emits `effect`, and what that test gives and expects. */
export type MockedProgram = {
  /** The program with `body` as its one `test` definition's body. */
  program: (body: string) => string;
  effect: string;
  /** The reducer the `reducer-test` runs, fired by a click on `target`. */
  reducer: string;
  target: string;
  /** The `reducer-test`'s `given.slots` and `expect.slots`. */
  slots: string;
  expectSlots: string;
};

/** The places a mock of `p.effect` is written in a test of `p.program`. */
export function mockPlaces(p: MockedProgram): MockPlaces {
  return {
    inReducerTest: (mock) =>
      p.program(`    reducer-test ${p.reducer}
        given  = {slots: ${p.slots}, event: {type: ui.click, target: ${p.target}}, mocks: {${p.effect}: ${mock}}}
        expect = {slots: ${p.expectSlots}, effects: []}`),
    inEpisodeTest: (mock) =>
      p.program(`    episode-test
        load   = "x.jsonl"
        mocks  = {${p.effect}: ${mock}}
        expect = {slots-equal: from-log}`),
  };
}

/** E0213 as `summariesOf` gives it, for a mock call of `form` for `effect` with `got` arguments. */
export const mockAritySummary = (
  effect: string,
  form: string,
  wants: number,
  got: number,
): string => `E0213 Mock "${form}" for "${effect}" expects ${wants} argument(s) but got ${got}`;
