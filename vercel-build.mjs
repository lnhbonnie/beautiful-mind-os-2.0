// Builds Beautiful Mind OS for Vercel using the Build Output API (v3):
//   .vercel/output/static            → the React app
//   .vercel/output/functions/api.func → the Express API as one Node function
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, ".vercel/output");
rmSync(out, { recursive: true, force: true });

// 1) Frontend
execSync("pnpm --filter @workspace/app run build", {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", PORT: "3000", BASE_PATH: "/" },
});
cpSync(path.join(root, "artifacts/app/dist/public"), path.join(out, "static"), { recursive: true });

// 2) API function (bundled with esbuild from the api-server package)
const apiDir = path.join(root, "artifacts/api-server");
const requireFromApi = createRequire(path.join(apiDir, "package.json"));
const { build } = requireFromApi("esbuild");
const funcDir = path.join(out, "functions/api.func");
mkdirSync(funcDir, { recursive: true });
await build({
  entryPoints: [path.join(apiDir, "src/vercel.ts")],
  platform: "node",
  target: "node22",
  bundle: true,
  format: "esm",
  outfile: path.join(funcDir, "index.mjs"),
  external: ["pg-native", "pino-pretty"],
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "info",
  banner: {
    js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';
globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);`,
  },
});
writeFileSync(
  path.join(funcDir, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 30 }, null, 2),
);

// 3) Routing: /api/* → function, everything else → static files, then SPA fallback
writeFileSync(
  path.join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "^/api(/.*)?$", dest: "/api" },
        { handle: "filesystem" },
        { src: "/.*", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log("Vercel build output ready at .vercel/output");
