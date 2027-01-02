// Run one acceptance scenario against a React app's sources: bundle them, mount the app in a window
// of its own and drive it through the DOM, as `kumiki run` drives a Kumiki app. Only what the
// scenarios here use is implemented, and `effects` and `state` have no meaning for a React app.

import { build } from "esbuild";
import { Window } from "happy-dom";
import { textMismatches } from "../../runtime/src/scenario/expect.ts";

/** React renders a step's change within a turn or two. A busy machine takes longer, so a step that
 *  does not hold yet is looked at again until the limit. */
const SETTLE_MS = 20;
const LIMIT_MS = 500;

/** The app under `src` as one script, or why it does not build. */
export async function bundleReact(src, nodeModules) {
  try {
    const out = await build({
      entryPoints: [`${src}/main.tsx`],
      bundle: true,
      write: false,
      outdir: "out",
      format: "iife",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      nodePaths: [nodeModules],
      logLevel: "silent",
    });
    return { code: out.outputFiles.find((f) => f.path.endsWith(".js")).text };
  } catch (e) {
    return { error: `does not build (${e.errors?.[0]?.text ?? e.message})` };
  }
}

/** Sets a control's value past React's own tracking of it, as typing does. */
function setValue(window, el, value) {
  const proto = Object.getPrototypeOf(el);
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new window.Event("input", { bubbles: true }));
  el.dispatchEvent(new window.Event("change", { bubbles: true }));
}

function find({ document }, selector, tag) {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`no element matching selector ${selector}`);
  if (el.disabled) throw new Error(`${selector} is disabled`);
  if (tag && !el.matches(tag)) throw new Error(`${selector} is no ${tag}`);
  return el;
}

/** What a step can do. Each throws when the page does not let it. */
const ACTIONS = {
  navigate(window, { navigate }) {
    window.history.pushState(null, "", navigate);
    window.dispatchEvent(new window.PopStateEvent("popstate", { state: null }));
  },
  clickText({ document }, { clickText }) {
    const el = [...document.querySelectorAll("button, a, [role='button']")].find((e) =>
      e.textContent.includes(clickText),
    );
    if (!el) throw new Error(`no clickable element with text "${clickText}"`);
    if (el.disabled) throw new Error(`"${clickText}" is disabled`);
    el.click();
  },
  click(window, { click }) {
    find(window, click).click();
  },
  fill(window, { fill, value }) {
    setValue(window, find(window, fill, "input, textarea"), value);
  },
  submit(window, { submit }) {
    const form = find(window, submit).closest("form");
    if (!form) throw new Error(`${submit} is in no form`);
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  },
  choose(window, { choose, value }) {
    const el = find(window, choose, "select");
    const options = [...el.options];
    const option =
      options.find((o) => o.textContent.trim() === value) ?? options.find((o) => o.value === value);
    if (!option) throw new Error(`no option "${value}" in ${choose}`);
    el.selectedIndex = options.indexOf(option);
    el.dispatchEvent(new window.Event("change", { bubbles: true }));
  },
};

/** The action a step takes, or null for one that only looks. */
function actionOf(step) {
  if (!step.do) return null;
  const act = ACTIONS[Object.keys(ACTIONS).find((kind) => kind in step.do)];
  if (!act) throw new Error(`a React scenario cannot ${Object.keys(step.do)[0]}`);
  return (window) => act(window, step.do);
}

/** Each criterion a bundle fails, with why. */
export async function reactFailures({ code, error }, criteria) {
  if (error) return Object.fromEntries(criteria.map((c) => [c.name, [error]]));
  const failed = {};
  for (const c of criteria) {
    const why = await runReactScenario(code, c.scenario);
    if (why !== null) failed[c.name] = [why];
  }
  return failed;
}

const settle = () => new Promise((done) => setTimeout(done, SETTLE_MS));

/** `attempt` until it returns nothing wrong, or what was wrong when the time was up. */
async function eventually(attempt) {
  const start = Date.now();
  let wrong = attempt();
  while (wrong.length > 0 && Date.now() - start < LIMIT_MS) {
    await settle();
    wrong = attempt();
  }
  return wrong;
}

/** The first step that failed and why, or null when the scenario passes. The steps after a failed
 *  one would act on a page the scenario does not describe, so they are not run. */
export async function runReactScenario(code, scenario) {
  const window = new Window({
    url: "http://localhost/",
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
    },
  });
  const errors = [];
  window.addEventListener("error", (e) => errors.push(String(e.error ?? e.message)));
  window.document.body.innerHTML = '<div id="root"></div>';
  const attempt = (what, run) => {
    try {
      run(window);
      return [];
    } catch (e) {
      return [`${what} failed: ${e?.message ?? e}`];
    }
  };
  try {
    const [broken] = attempt("the app", () => window.eval(code));
    if (broken) return broken;
    for (const [i, step] of scenario.steps.entries()) {
      const action = actionOf(step);
      let wrong = action ? await eventually(() => attempt("action", action)) : [];
      if (wrong.length === 0) {
        await settle();
        wrong = await eventually(() => {
          const text = window.document.body.textContent.replace(/\s+/g, " ").trim();
          return textMismatches(step.expect ?? {}, text, "DOM");
        });
      }
      wrong.push(...errors.map((e) => `error: ${e}`));
      if (wrong.length > 0) return `step ${i} (${step.label ?? "no label"}): ${wrong.join("; ")}`;
    }
    return null;
  } finally {
    await window.happyDOM.close();
  }
}
