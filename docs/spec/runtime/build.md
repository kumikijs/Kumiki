# 10.4 `kumiki build` {#build}

`kumiki build` writes the files that a browser runs. The result is a page that shows only the app, or with [`--module`](#module) a module that another page shows the app with.

```sh
kumiki build app.kumiki dist
```

It writes these files.

```
dist/
├── index.html
├── app.js
└── runtime/
    ├── core.js
    ├── stdlib.js
    └── …
```

| File | Contents |
|---|---|
| `index.html` | The page. It has an element with the id `root`, loads `app.js`, and says what the [`meta`](../language/app.md#meta) of the app says |
| `app.js` | The app. It shows itself in `#root` |
| `runtime/` | The parts of the runtime that the app uses |
| `providers.js` | The implementations in [`kumiki.providers.ts`](../stdlib/capabilities.md#providers), when there is that file |

- The first argument is a file or a [folder](../language/program.md#files). The second is the folder to write to, which is made when it does not exist.
- A program with an error writes nothing. The exit code is 1.
- A file in the folder that the build does not write stays there.

## 10.4.1 Images and Other Files {#public}

What the app shows from a URL, such as an image or the `favicon`, goes in `public/`, a folder next to the program. The build copies what is in it into the folder it writes, and [`kumiki dev`](./dev.md) serves the same files.

| File | Where it is served | In the program |
|---|---|---|
| `public/logo.svg` | `/logo.svg` | `image(src="logo.svg", alt="Logo")` |
| `public/img/cat.jpg` | `/img/cat.jpg` | `image(src="img/cat.jpg", alt="A cat")` |

- A URL with no `/` before it holds under any [base path](#base).
- A file next to the program that is not in `public/` is not served, by either command.
- A file in `public/` with the name of one that the build writes, such as `app.js`, stops the build.
- A URL written out in the program that there is no file for is a warning ([W0244](../errors/tiles.md#w0244)).

## 10.4.2 Options {#options}

| Option | Meaning |
|---|---|
| `--minify` | Make `app.js` and the files of `runtime/` as small as possible |
| `--bundle` | The same as `--minify`, with all of it in `app.js`. There is no `runtime/` |
| `--hash`, `--no-hash` | Whether the names of the scripts have a [hash](#hash). They have one with `--minify` and `--bundle`, unless there is a `--no-hash` |
| `--fallback <name>` | Write the page under this name too, such as `404.html`, for a [host that answers a path without a file with it](#publish) |
| `--base <path>` | The [base path](#base) |
| `--module` | Write a [module](#module) in place of a page |

`--bundle` makes the first visit the smallest. With `--minify`, a visitor who comes back after a change of the app usually loads only the script of the app again.

### File Names {#hash}

With `--minify` or `--bundle`, the scripts go in `assets/`, and each has a hash of what is in it in its name.

```
dist/
├── index.html
└── assets/
    ├── app-B0CxYKaI.js
    └── runtime/
        ├── core-C-5yJs1i.js
        └── …
```

- A file that changes gets another name, and `index.html` refers to it by that. So a browser never takes an old file for a new one.
- The files of earlier builds stay in the folder. Empty it before a build to have only the new ones.
- Without a hash, the names are `app.js` and `runtime/`. They are also those of a [module](#module), which a page imports by its name.

## 10.4.3 Publishing {#publish}

Any server of static files can publish the folder.

- For an app with more than one path, have the server answer a path that has no file with `index.html`. Without that, a page cannot be opened directly or loaded again. For a host that answers with a `404.html` of yours, write one with `--fallback 404.html`.
- Have the browser check for a newer `index.html` each time (`Cache-Control: no-cache`). It can keep what is in `assets/` (`Cache-Control: max-age=31536000, immutable`).
- Without a [hash](#hash) in their names, the scripts have to be checked each time too. With an old file of `runtime/` and a new `app.js`, the page may stay blank.
- Opening `index.html` from the disk shows nothing, because a browser does not load modules from a `file:` URL.

[Deploying an App](../../guide/deploying.md) has the settings for common hosts.

## 10.4.4 Base Path {#base}

The **base path** is the path of the server below which the app is published. It is `/` unless it is set. An app at `https://example.com/my-app/` has the base path `/my-app/`.

```sh
kumiki build app.kumiki dist --base /my-app/
```

The program does not contain the base path. Its `routes`, `link` and `navigate` are paths below it, so the same program can be published anywhere.

| With the base path `/my-app/` | |
|---|---|
| The page at `/my-app/todos/7` | shows the route `/todos/:id`. `route.path` is `/todos/7` |
| `link(to="/about")` | leads to `/my-app/about` |
| `image(src="/logo.png")` | loads `/logo.png` of the server. The base path applies only to routes |
| `image(src="logo.png")` | loads `/my-app/logo.png` |

| Where the app is built or shown | How to set it |
|---|---|
| `kumiki build`, `kumiki dev` | `--base` |
| [Vite plugin](./vite.md) | `base` of Vite. `base` of the plugin when the pages are at another path |
| [`mount`](./embedding.md#mount), `hydrate`, `defineKumikiElement`, [`renderToString`](./ssr.md#render) | `base` of the options. It comes before the one the app was built with |

An app that opens outside its base path shows `/404`, and an [`app.error`](../lifecycle/errors.md#app-error) event happens. An app whose `routes` have only `/` shows that page instead.

## 10.4.5 `--module` {#module}

`--module` writes a module in place of a page. Importing it shows nothing until the page calls `mount`.

```sh
kumiki build counter.kumiki generated/counter --module
```

A page then shows the app with `mount`.

```js
import { createApp, mount } from "./generated/counter/app.js";

const { dispose } = mount(createApp(), document.querySelector("#counter"), { router: "memory" });
```

| File | Contents |
|---|---|
| `app.js` | The module |
| `app.d.ts` | Its types, for TypeScript |
| `package.json` | Tells the tools that the files are ES modules. One that exists is kept |
| `runtime/` | The parts of the runtime that the app uses. Not written with `--bundle` |

| Export of `app.js` | Value |
|---|---|
| `createApp` | A function that makes an app with a state of its own |
| `default` | One app, which everything that imports the module shares |
| [`mount`](./embedding.md#mount), [`hydrate`](./ssr.md#hydrate), [`defineKumikiElement`](./embedding.md#element) | The functions that show an app of this module |

The module needs no package and no plugin. A browser can load it as it is, and any bundler can include it. Run the command again after a change of the program.

## 10.4.6 Content Security Policy {#csp}

An app runs under a `Content-Security-Policy` that lets in no inline script, no inline style and no `eval`. A page that `kumiki build` writes runs under this one, the strictest.

```text
Content-Security-Policy: default-src 'none'; script-src 'self'; base-uri 'self'; require-trusted-types-for 'script'; trusted-types 'none'
```

Add the servers that the app loads from, or `'self'` for that of the page.

| The app | Directive |
|---|---|
| sends an [HTTP request](../http/requests.md), or uses a [`Stream` or a WebSocket](../http/streams.md) | `connect-src` |
| shows an [`image`](../stdlib/elements.md), a `favicon` or a background image | `img-src`, with `blob:` for a [`file-url`](../stdlib/functions.md#file-url) |
| shows a [`video`](../stdlib/elements.md) | `media-src` |

Everywhere else, how the app is shown says what its styles need.

| How the app is shown | What its styles need |
|---|---|
| `defineKumikiElement` with [`shadow: true`](./embedding.md#element) | Nothing |
| [`mount`](./embedding.md#mount), [`hydrate`](./ssr.md#hydrate), and `defineKumikiElement` without `shadow` | `adoptStyles: true` in the options and nothing in the policy, or a `nonce` in both |
| The HTML of [`renderToString`](./ssr.md#render) | A `nonce` in the options, and in the `style-src` of the response |

- A `nonce` is a random text, a new one for each response. The policy has it as `style-src 'nonce-…'`.
- With a `nonce`, the HTML of `renderToString` has no `style` attribute, which a policy refuses even then.
- With `adoptStyles: true`, the styles of the app come after every sheet of the page. The CSS of the page still [wins over them](../style/props.md#precedence), except in a `@layer` of its own. For that, the page names the layer of the app first: `@layer kumiki, base, components;`. A page that `kumiki build` writes has its styles in this way too.
