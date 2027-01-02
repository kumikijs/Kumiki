# Deploying an App

`kumiki build` writes static files. Any host of static files can serve them, with no Node.js and no server of your own.

```sh
kumiki build app.kumiki dist --minify
```

Upload `dist/`, and tell the host the following.

| What to set | Why |
|---|---|
| Answer a path without a file with `index.html` | The paths of your `routes`, such as `/todos/7`, are not files. A page that is opened directly or loaded again asks the host for them |
| `Cache-Control: no-cache` for `index.html` | A visitor gets the new version as soon as you publish it |
| `Cache-Control: max-age=31536000, immutable` for `assets/` | The names in it change with what is in the files, so a browser never has to ask again |

An app whose only path is `/` does not need the first one.

A site that sends a `Content-Security-Policy` can keep it strict: an app needs no `'unsafe-inline'`. [The spec](../spec/runtime/build.md#csp) has the policy to start from.

| The app | The option of the build |
|---|---|
| is served under a path, such as `https://name.example/my-app/` | `--base /my-app/` |
| is on a host that answers with a `404.html` of yours | `--fallback 404.html` |
| is to load as little as possible at the first visit | `--bundle`, in place of `--minify` |

[`kumiki build`](../spec/runtime/build.md) defines every option.

## Common hosts {#hosts}

A file that the host reads from the published folder goes in `public/`, next to the program. The build [copies it](../spec/runtime/build.md#public).

### Cloudflare {#cloudflare}

For Workers, set what answers a path without a file in `wrangler.jsonc`, and publish with `npx wrangler deploy`.

```json
{
  "name": "my-app",
  "compatibility_date": "2027-01-01",
  "assets": { "directory": "./dist", "not_found_handling": "single-page-application" }
}
```

Pages answers with `index.html` by itself, as long as there is no `404.html`.

Both have the browser check every file each time. To let it keep the scripts, write `public/_headers`.

```text
/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

### Netlify {#netlify}

Write `public/_redirects`. The `public/_headers` above works here too.

```text
/* /index.html 200
```

### Vercel {#vercel}

Write `vercel.json` in the root of the project.

```json
{
  "buildCommand": "npx kumiki build app.kumiki dist --minify",
  "outputDirectory": "dist",
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    }
  ]
}
```

### GitHub Pages {#github-pages}

A project is served under the name of its repository, and a path without a file is answered with `404.html`.

```sh
kumiki build app.kumiki dist --minify --base /my-repo/ --fallback 404.html
```

- The page that `404.html` starts shows the path that was asked for. Its status is 404 all the same, so a search engine may leave it out.
- The headers cannot be changed. A browser may keep `index.html` for ten minutes, and shows the version before until then.

### nginx {#nginx}

```nginx
server {
  root /var/www/my-app;

  location / {
    try_files $uri /index.html;
    add_header Cache-Control "no-cache";
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
}
```

## Pages for search engines and link previews {#rendered}

`index.html` has the title, the description and the image of [`app.meta`](../spec/language/app.md#meta), which are the same for every path. To give each path its own, or to send the content of a page before its script runs, [render the app on a server](../spec/runtime/ssr.md).
