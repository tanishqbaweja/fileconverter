import vinext from "vinext";
import { defineConfig } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { sites } from "./build/sites-vite-plugin";
import { svgQualificationAssets } from "./build/svg-qualification-assets";
import { staticWorkerAssets } from "./build/static-worker-assets";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  // Keep the executed application's compatibility semantics stable when the
  // pinned local SDK/workerd version changes.
  compatibility_date: "2026-05-15",
  compatibility_flags: ["nodejs_compat"],
  // Enforce the static-only policy before platform asset routing for every
  // method. GET/HEAD can still use Vinext's direct ASSETS binding afterwards.
  assets: { binding: "ASSETS", run_worker_first: true },
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");
  const localSvgQualification = process.env.WITHIN_LOCAL_SVG_QUALIFICATION === "1";
  const localMkvPicker = command === "build" && process.env.WITHIN_LOCAL_MKV_PICKER === "1";
  const hevcPicker = command === "build" && process.env.WITHIN_LOCAL_MKV_PICKER === "hevc";

  return {
    define: {
      __WITHIN_LOCAL_SVG_QUALIFICATION__: JSON.stringify(localSvgQualification),
      __WITHIN_LOCAL_MKV_PICKER__: JSON.stringify(localMkvPicker),
      __WITHIN_LOCAL_HEVC_PICKER__: JSON.stringify(hevcPicker),
    },
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      vinext(),
      sites(),
      svgQualificationAssets(localSvgQualification),
      staticWorkerAssets(hevcPicker ? "hevc" : localMkvPicker),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
