#!/usr/bin/env node
// Builds the two Cloudflare Pages bundles from website/:
//   dist/       main site (landing + changelog; docs.html redirects to the docs origin when configured)
//   dist-docs/  docs site (docs.html served at /, links back to the main site origin)
//
// Config comes from website/site.config.json, overridable with env vars:
//   SITE_ORIGIN, DOCS_ORIGIN, PAGES_PROJECT, DOCS_PAGES_PROJECT
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const DIST_DOCS = path.join(ROOT, "dist-docs");

const trimSlash = (u) => String(u || "").replace(/\/+$/, "");

function loadConfig() {
  let fileCfg = {};
  const cfgPath = path.join(ROOT, "site.config.json");
  if (fs.existsSync(cfgPath)) {
    try { fileCfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")); }
    catch (e) { throw new Error("site.config.json is not valid JSON: " + e.message); }
  }
  return {
    siteOrigin: trimSlash(process.env.SITE_ORIGIN || fileCfg.siteOrigin || ""),
    docsOrigin: trimSlash(process.env.DOCS_ORIGIN || fileCfg.docsOrigin || ""),
    pagesProject: process.env.PAGES_PROJECT || fileCfg.pagesProject || "orion-executor",
    docsPagesProject: process.env.DOCS_PAGES_PROJECT || fileCfg.docsPagesProject || "orion-executor-docs",
  };
}

function copyDir(src, dst, skip = () => false) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skip(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
}

const SKIP_TOP = new Set(["dist", "dist-docs", "tools", "site.config.json", "node_modules", ".git", ".wrangler"]);

function htmlEscape(s) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Content-hash local css/js URLs so a deploy never pairs new HTML with a
// cached old stylesheet/script (assets are served with a 1-day max-age).
const assetHashes = new Map();
function hashAsset(rel) {
  if (!assetHashes.has(rel)) {
    const buf = fs.readFileSync(path.join(ROOT, rel));
    assetHashes.set(rel, crypto.createHash("sha1").update(buf).digest("hex").slice(0, 8));
  }
  return assetHashes.get(rel);
}
function versionAssets(html) {
  return html.replace(/(href|src)="(assets\/(?:css|js)\/[^"?]+)"/g, (m, attr, rel) => {
    if (!fs.existsSync(path.join(ROOT, rel))) return m;
    return attr + '="' + rel + '?v=' + hashAsset(rel) + '"';
  });
}

// Main site: point docs links at the docs origin when it is configured
function rewriteMainLinks(html, cfg) {
  if (!cfg.docsOrigin) return html;
  return html.replace(/href="docs\.html(#[^"]*)?"/g, (_, hash) => {
    const target = hash ? cfg.docsOrigin + "/" + hash : cfg.docsOrigin + "/";
    return 'href="' + target + '"';
  });
}

// Docs site: docs links become in-page anchors, links to other pages go to the main site origin
function rewriteDocsLinks(html, cfg) {
  const site = cfg.siteOrigin;
  const home = site ? site + "/" : "index.html";
  const changelog = site ? site + "/changelog.html" : "changelog.html";
  let out = html;
  out = out.replace(/href="docs\.html(#[^"]*)?"/g, (_, hash) => 'href="' + (hash || "#introduction") + '"');
  out = out.replace(/href="index\.html"/g, 'href="' + home + '"');
  out = out.replace(/href="index\.html(#[^"]*)"/g, (_, hash) => 'href="' + home + hash + '"');
  out = out.replace(/href="changelog\.html"/g, 'href="' + changelog + '"');
  return out;
}

function redirectPage(target) {
  const t = htmlEscape(target);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Documentation — Orion</title>
  <meta name="robots" content="noindex">
  <link rel="canonical" href="${t}">
  <meta http-equiv="refresh" content="0; url=${t}">
  <script>location.replace(${JSON.stringify(target)} + (location.hash || ""));</script>
</head>
<body style="background:#090a0e;color:#e6e8ee;font-family:system-ui,sans-serif;padding:40px">
  <p>Documentation moved to <a href="${t}" style="color:#c9c6ff">${t}</a>.</p>
</body>
</html>
`;
}

const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), camera=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'

/assets/img/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800

/assets/css/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800

/assets/js/*
  Cache-Control: public, max-age=86400, stale-while-revalidate=604800
`;

const ROBOTS = (origin) => `User-agent: *
Allow: /
${origin ? "Sitemap: " + origin + "/sitemap.xml\n" : ""}`;

function sitemap(origin, pages) {
  if (!origin) return "";
  const urls = pages.map((p) => "  <url><loc>" + origin + p + "</loc></url>").join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function build() {
  const cfg = loadConfig();
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.rmSync(DIST_DOCS, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });
  fs.mkdirSync(DIST_DOCS, { recursive: true });

  copyDir(ROOT, DIST, (name) => SKIP_TOP.has(name));
  copyDir(path.join(ROOT, "assets"), path.join(DIST_DOCS, "assets"));

  const docsSrc = fs.readFileSync(path.join(ROOT, "docs.html"), "utf8");
  const docsIndex = versionAssets(rewriteDocsLinks(docsSrc, cfg))
    .replace(/<title>Documentation — Orion<\/title>/, "<title>Orion Documentation</title>");

  // Main site
  for (const page of ["index.html", "changelog.html"]) {
    const src = fs.readFileSync(path.join(ROOT, page), "utf8");
    fs.writeFileSync(path.join(DIST, page), versionAssets(rewriteMainLinks(src, cfg)));
  }
  if (cfg.docsOrigin) {
    fs.writeFileSync(path.join(DIST, "docs.html"), redirectPage(cfg.docsOrigin + "/"));
  } else {
    fs.writeFileSync(path.join(DIST, "docs.html"), versionAssets(rewriteMainLinks(docsSrc, cfg)));
  }
  fs.writeFileSync(path.join(DIST, "_headers"), HEADERS);
  fs.writeFileSync(path.join(DIST, "robots.txt"), ROBOTS(cfg.siteOrigin));
  const mainSitemap = sitemap(cfg.siteOrigin, ["/", "/changelog.html"]);
  if (mainSitemap) fs.writeFileSync(path.join(DIST, "sitemap.xml"), mainSitemap);

  // Docs site
  fs.writeFileSync(path.join(DIST_DOCS, "index.html"), docsIndex);
  fs.writeFileSync(path.join(DIST_DOCS, "docs.html"), versionAssets(rewriteDocsLinks(docsSrc, cfg)));
  fs.writeFileSync(path.join(DIST_DOCS, "_headers"), HEADERS);
  fs.writeFileSync(path.join(DIST_DOCS, "robots.txt"), ROBOTS(cfg.docsOrigin));
  const docsSitemap = sitemap(cfg.docsOrigin, ["/"]);
  if (docsSitemap) fs.writeFileSync(path.join(DIST_DOCS, "sitemap.xml"), docsSitemap);
  fs.writeFileSync(path.join(DIST_DOCS, "_redirects"), "/docs.html / 301\n");

  const count = (dir) => {
    let n = 0, bytes = 0;
    const walk = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else { n++; bytes += fs.statSync(p).size; }
      }
    };
    walk(dir);
    return { files: n, kb: Math.round(bytes / 1024) };
  };
  const mainStat = count(DIST);
  const docsStat = count(DIST_DOCS);
  return { cfg, mainStat, docsStat };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { cfg, mainStat, docsStat } = build();
  console.log("siteOrigin : " + (cfg.siteOrigin || "(not set - relative links)"));
  console.log("docsOrigin : " + (cfg.docsOrigin || "(not set - docs stay on the main site)"));
  console.log("dist/      : " + mainStat.files + " files, " + mainStat.kb + " KB  -> Pages project '" + cfg.pagesProject + "'");
  console.log("dist-docs/ : " + docsStat.files + " files, " + docsStat.kb + " KB  -> Pages project '" + cfg.docsPagesProject + "'");
  if (cfg.docsOrigin) {
    console.log("docs.html on the main site redirects to " + cfg.docsOrigin + "/");
  }
}

export { build, loadConfig };
