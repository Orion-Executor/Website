#!/usr/bin/env node
// Builds dist/ + dist-docs/ and deploys both to Cloudflare Pages with wrangler.
//
//   node tools/deploy.mjs                 build + deploy
//   node tools/deploy.mjs --build-only    build only
//   node tools/deploy.mjs --with-docs     deploy dist-docs/ even when docsOrigin is not set
//   node tools/deploy.mjs --attach-domain attach siteOrigin / docsOrigin hostnames as Pages custom domains (needs CLOUDFLARE_API_TOKEN)
//
// Auth: `npx wrangler login` once, or export CLOUDFLARE_API_TOKEN (+ CLOUDFLARE_ACCOUNT_ID).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "./build.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const isWin = process.platform === "win32";
const NPX = isWin ? "npx.cmd" : "npx";

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: opts.capture ? ["ignore", "pipe", "pipe"] : "inherit",
    encoding: "utf8",
    shell: isWin,
    env: Object.assign({}, process.env, opts.env || {}),
  });
  return { code: res.status, out: (res.stdout || "") + (res.stderr || "") };
}

function wrangler(wranglerArgs, opts = {}) {
  return run(NPX, ["--yes", "wrangler@latest", ...wranglerArgs], opts);
}

function ensureProject(name) {
  const r = wrangler(["pages", "project", "create", name, "--production-branch", "main"], { capture: true });
  const out = r.out || "";
  if (r.code === 0) { console.log("created Pages project '" + name + "'"); return; }
  if (/already exists|already been taken|exists/i.test(out)) { console.log("Pages project '" + name + "' exists"); return; }
  if (/not authenticated|login|CLOUDFLARE_API_TOKEN/i.test(out)) {
    console.error("wrangler is not authenticated.\n" + out.trim());
    process.exit(2);
  }
  console.log("project create note for '" + name + "': " + out.trim().split("\n").slice(-3).join(" | "));
}

async function cfApi(method, apiPath, body, token) {
  const res = await fetch("https://api.cloudflare.com/client/v4" + apiPath, {
    method,
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (_) {}
  return { status: res.status, json };
}

async function attachDomain(token, accountId, project, hostname) {
  const add = await cfApi("POST", `/accounts/${accountId}/pages/projects/${project}/domains`, { name: hostname }, token);
  const ok = add.json && add.json.success;
  const already = add.json && Array.isArray(add.json.errors) && add.json.errors.some((e) => /already|exists/i.test(e.message || ""));
  if (ok || already) {
    console.log("custom domain " + hostname + " -> " + project + (already ? " (already attached)" : " attached"));
  } else {
    console.log("custom domain " + hostname + " -> " + project + " failed: " + JSON.stringify(add.json && add.json.errors || add.status));
    return false;
  }
  const st = await cfApi("GET", `/accounts/${accountId}/pages/projects/${project}/domains/${hostname}`, null, token);
  const status = st.json && st.json.result && st.json.result.status;
  if (status) console.log("  domain status: " + status);
  return true;
}

async function main() {
  const { cfg } = build();
  console.log("built dist/ and dist-docs/");
  if (args.has("--build-only")) return;

  const who = wrangler(["whoami"], { capture: true });
  if (who.code !== 0 || /not authenticated|You are not authenticated/i.test(who.out)) {
    console.error("Not logged in to Cloudflare. Run `npx wrangler login` (or set CLOUDFLARE_API_TOKEN) and retry.");
    process.exit(2);
  }

  ensureProject(cfg.pagesProject);
  const mainDeploy = wrangler(["pages", "deploy", "dist", "--project-name", cfg.pagesProject, "--branch", "main", "--commit-dirty=true"]);
  if (mainDeploy.code !== 0) process.exit(mainDeploy.code || 1);

  const deployDocs = !!cfg.docsOrigin || args.has("--with-docs");
  if (deployDocs) {
    ensureProject(cfg.docsPagesProject);
    const docsDeploy = wrangler(["pages", "deploy", "dist-docs", "--project-name", cfg.docsPagesProject, "--branch", "main", "--commit-dirty=true"]);
    if (docsDeploy.code !== 0) process.exit(docsDeploy.code || 1);
  } else {
    console.log("skipped dist-docs/ (docsOrigin is empty; pass --with-docs to deploy it anyway)");
  }

  if (args.has("--attach-domain")) {
    const token = process.env.CLOUDFLARE_API_TOKEN;
    if (!token) { console.error("--attach-domain needs CLOUDFLARE_API_TOKEN"); process.exit(2); }
    let accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    if (!accountId) {
      const acc = await cfApi("GET", "/accounts", null, token);
      accountId = acc.json && acc.json.result && acc.json.result[0] && acc.json.result[0].id;
    }
    if (!accountId) { console.error("could not resolve Cloudflare account id"); process.exit(2); }
    if (cfg.siteOrigin) await attachDomain(token, accountId, cfg.pagesProject, new URL(cfg.siteOrigin).hostname);
    if (cfg.docsOrigin) await attachDomain(token, accountId, cfg.docsPagesProject, new URL(cfg.docsOrigin).hostname);
  }
}

main().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
