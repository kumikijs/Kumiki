import { describe, expect, it } from "vitest";
import { pointedErrorsOf } from "./helpers/diagnostics.ts";

// Each misspelt name sits on a line below the one its definition starts on, so a report at the
// definition is told apart from one at the name.
const ROUTE = `tile Home = text("home")
tile About = text("about")
app A
    caps   = []
    routes = {
        "/"      -> Home,
        "/about" -> Abuot,
        "/404"   -> Home
    }
    init   = []
`;

const ROUTE_ONE_LINE = `tile Home = text("home")
tile About = text("about")
app A
    caps   = []
    routes = {"/" -> Home, "/about" -> Abuot, "/404" -> Home}
    init   = []
`;

const SUB_ROUTE = `tile Home = text("home")
tile Billing = text("billing")
tile Settings
    sub-routes = {
        "/settings/billing" -> Biling
    }
    = column(route-outlet())
app A
    caps   = []
    routes = {"/" -> Home, "/settings/*" -> Settings, "/404" -> Home}
    init   = []
`;

const ERROR_BOUNDARY = `tile Fallback = text("oops")
tile Guarded
    error-boundary = Fallbak
    = text("guarded")
tile App = column(Guarded)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const testOf = (target: string) => `tile Header = text("h")
tile App = column(Header)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test header-shows =
    tile-test ${target}
        given  = {slots: {}}
        expect = text("h")
`;

const ROUTE_MESSAGE = 'Route "/about" targets undefined tile "Abuot" — did you mean "About"?';

describe("an E0105 for a tile a route, a sub-route, an error-boundary or a tile-test names", () => {
  it.each([
    ["a route in a multi-line route map", ROUTE, ROUTE_MESSAGE, "Abuot,"],
    ["a route in a one-line route map", ROUTE_ONE_LINE, ROUTE_MESSAGE, 'Abuot, "/404" -> Home}'],
    [
      "a sub-route",
      SUB_ROUTE,
      'Sub-route "/settings/billing" in tile "Settings" targets undefined tile "Biling" — did you mean "Billing"?',
      "Biling",
    ],
    [
      "an error-boundary",
      ERROR_BOUNDARY,
      'Tile "Guarded" declares error-boundary "Fallbak", which is not a tile — did you mean "Fallback"?',
      "Fallbak",
    ],
    [
      "a tile-test target",
      testOf("Haeder"),
      'Reference to undefined tile "Haeder" — did you mean "Header"?',
      "Haeder",
    ],
    [
      "a tile-test target that is a built-in tile",
      testOf("text"),
      'Tile-test target "text" is a built-in tile — a tile-test can only name a tile the program defines',
      "text",
    ],
  ])("is reported at the name, for %s", (_, src, message, text) => {
    expect(pointedErrorsOf(src)).toEqual([{ code: "E0105", message, text }]);
  });
});
