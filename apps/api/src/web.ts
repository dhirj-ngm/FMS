import fastifyStatic from "@fastify/static";
import type { FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Serves the built operator terminal and TV dashboard from the API process.
 *
 * On site there is one server, one port and one origin — which is what the
 * session cookie already assumes. Vite is a development tool and is not part of
 * the deployment, so without this the container would serve an API and no UI.
 *
 * `src/` and `dist/` sit at the same depth, so this resolves to apps/web/dist in
 * both dev and the compiled image.
 */
export const WEB_DIST = resolve(import.meta.dirname, "../../web/dist");

export async function registerWebUi(app: FastifyInstance): Promise<boolean> {
  if (!existsSync(resolve(WEB_DIST, "index.html"))) {
    // Expected in dev (Vite serves the UI and proxies /api here) and in tests.
    app.log.warn({ dir: WEB_DIST }, "web UI not built — serving the API only");
    return false;
  }

  await app.register(fastifyStatic, {
    root: WEB_DIST,
    // Serves the operator terminal at "/". Without this, a bare directory request
    // is answered with 403 rather than reaching the not-found handler below.
    index: ["index.html"],
    setHeaders(res, path) {
      // Vite fingerprints asset filenames, so they can be cached indefinitely.
      // The HTML must not be, or the wall display keeps running an old build
      // after an update with nobody there to press reload.
      if (path.endsWith(".html")) res.header("cache-control", "no-cache");
      else res.header("cache-control", "public, max-age=31536000, immutable");
    },
  });

  // Neither UI uses a client-side router, so this only catches typos — including
  // the trailing-dot "dashboard.html." case, which previously fell through to the
  // operator terminal and silently showed the wrong screen. Naming both entry
  // points beats a blank display nobody on the floor can diagnose.
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/") || request.url.startsWith("/socket.io")) {
      return reply.code(404).send({ error: "Not found.", code: "NOT_FOUND" });
    }
    return reply.code(404).type("text/html").send(NOT_FOUND_PAGE);
  });

  return true;
}

const NOT_FOUND_PAGE = `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Page not found — FMS</title>
<style>
  body{font:16px/1.5 system-ui,sans-serif;background:#0f172a;color:#e2e8f0;
       display:grid;place-items:center;height:100vh;margin:0;text-align:center}
  a{color:#38bdf8;display:block;margin:.75rem 0;font-size:1.25rem}
</style>
<div>
  <h1>That address doesn't exist</h1>
  <a href="/">Operator terminal</a>
  <a href="/dashboard.html">Floor dashboard</a>
</div>`;
