/* Orion website scripts */
(function () {
  "use strict";

  const SITE_CONFIG = {
    discordUrl: "https://discord.gg/ZqxVea3Uwg",
    uiRepo: "Orion-Executor/UI",
    moduleRepo: "Orion-Executor/Module",
    emulatorRepo: "Orion-Executor/Emulator",
  };
  window.ORION_SITE_CONFIG = SITE_CONFIG;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  /* Toast */
  let toastTimer = null;
  function showToast(msg) {
    let el = $(".toast-note");
    if (!el) {
      el = document.createElement("div");
      el.className = "toast-note";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* Discord links */
  $$("[data-discord]").forEach((a) => {
    if (SITE_CONFIG.discordUrl) {
      a.setAttribute("href", SITE_CONFIG.discordUrl);
      a.setAttribute("target", "_blank");
      a.setAttribute("rel", "noopener");
    } else {
      a.setAttribute("href", "#");
      a.addEventListener("click", (e) => {
        e.preventDefault();
        showToast("Discord invite link is not configured yet — set discordUrl in assets/js/app.js");
      });
    }
  });

  /* Sticky header */
  const header = $(".site-header");
  function syncHeader() {
    if (!header) return;
    header.classList.toggle("scrolled", window.scrollY > 12);
  }
  syncHeader();
  window.addEventListener("scroll", syncHeader, { passive: true });

  /* Mobile menu */
  const navToggle = $(".nav-toggle");
  const mobileMenu = $(".mobile-menu");
  if (navToggle && mobileMenu) {
    navToggle.addEventListener("click", () => {
      const open = mobileMenu.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(open));
    });
    $$("a", mobileMenu).forEach((a) =>
      a.addEventListener("click", () => mobileMenu.classList.remove("open"))
    );
  }

  /* Luau syntax highlighter */
  const KW = new Set([
    "local", "function", "end", "if", "then", "else", "elseif", "return", "for",
    "in", "do", "while", "repeat", "until", "and", "or", "not", "true", "false",
    "nil", "break", "continue", "type", "export",
  ]);
  const BLT = new Set([
    "game", "workspace", "script", "Instance", "Vector2", "Vector3", "CFrame",
    "Color3", "UDim", "UDim2", "Enum", "task", "math", "string", "table", "print",
    "warn", "pairs", "ipairs", "next", "select", "require", "pcall", "xpcall",
    "assert", "error", "tostring", "tonumber", "typeof", "type", "tick", "os",
    "getgenv", "getrenv", "gethui", "getconnections", "getinstances", "getgc",
    "hookfunction", "hookmetamethod", "newcclosure", "clonefunction", "identifyexecutor",
    "Drawing", "DrawingImmediate", "imgui", "request", "http_request", "WebSocket",
    "writefile", "readfile", "appendfile", "listfiles", "isfile", "isfolder",
    "makefolder", "crypt", "json", "Regex", "base64encode", "base64decode",
    "getrawmetatable", "setreadonly", "getmetatable", "setmetatable", "loadstring",
    "getscriptbytecode", "getscriptclosure", "cloneref", "firesignal", "queue_on_teleport",
    "run_on_actor", "run_on_thread", "LuaStateProxy", "getactors", "getthreadidentity",
    "setthreadidentity", "decompile", "disassemble", "saveinstance", "getperf", "self",
  ]);

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function highlightLuau(src) {
    const re = /(--\[\[[\s\S]*?\]\]|--[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\[\[[\s\S]*?\]\])|\b(0x[0-9a-fA-F_]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
    let out = "";
    let last = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      out += esc(src.slice(last, m.index));
      const full = m[0];
      if (m[1]) out += '<span class="tk-com">' + esc(m[1]) + "</span>";
      else if (m[2]) out += '<span class="tk-str">' + esc(m[2]) + "</span>";
      else if (m[3]) out += '<span class="tk-num">' + esc(m[3]) + "</span>";
      else if (m[4]) {
        if (KW.has(full)) out += '<span class="tk-kw">' + full + "</span>";
        else if (BLT.has(full)) out += '<span class="tk-blt">' + full + "</span>";
        else if (src[re.lastIndex] === "(" || /^\s*\(/.test(src.slice(re.lastIndex, re.lastIndex + 4)))
          out += '<span class="tk-fn">' + full + "</span>";
        else out += esc(full);
      } else {
        out += esc(full);
      }
      last = re.lastIndex;
    }
    out += esc(src.slice(last));
    return out;
  }
  window.orionHighlightLuau = highlightLuau;

  $$("[data-lang='luau']").forEach((el) => {
    if (el.dataset.raw === "1") return;
    const text = el.textContent.replace(/^\n+/, "").replace(/\s+$/, "");
    el.innerHTML = highlightLuau(text);
  });

  /* Showcase tabs */
  const stabs = $$(".showcase-tab");
  if (stabs.length) {
    stabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-pane");
        stabs.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        $$(".preview-pane").forEach((p) => {
          p.classList.toggle("active", p.id === id);
        });
      });
    });
  }

  /* Bento spotlight hover */
  $$(".bcard").forEach((card) => {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", ((e.clientX - r.left) / r.width) * 100 + "%");
      card.style.setProperty("--my", ((e.clientY - r.top) / r.height) * 100 + "%");
    });
  });

  /* FAQ accordion */
  $$(".faq-item").forEach((item) => {
    const q = $(".faq-q", item);
    const a = $(".faq-a", item);
    if (!q || !a) return;
    q.addEventListener("click", () => {
      const open = item.classList.toggle("open");
      q.setAttribute("aria-expanded", String(open));
      a.style.maxHeight = open ? a.scrollHeight + "px" : "0px";
    });
  });

  /* Copy buttons */
  const COPY_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M15.2402 5.61426C17.9551 5.61426 19.3127 5.61431 20.1562 6.46094C20.9998 7.30786 21 8.67127 21 11.3975V16.2168C21 18.9429 20.9998 20.3064 20.1562 21.1533C19.3127 21.9998 17.955 22 15.2402 22H12.3604C9.64515 22 8.2869 22.0002 7.44336 21.1533C6.59984 20.3064 6.60059 18.9429 6.60059 16.2168V11.3975C6.60059 8.67128 6.59984 7.30786 7.44336 6.46094C8.28689 5.61402 9.64506 5.61426 12.3604 5.61426H15.2402Z"/><path fill="currentColor" d="M15.2402 2C16.7616 2.0001 18.0629 2.94764 18.5898 4.28711C17.7091 4.16822 16.6114 4.16887 15.335 4.16895H12.2656C10.9891 4.16887 9.8886 4.16821 9.00781 4.28711C8.06393 4.41454 7.15966 4.70266 6.42578 5.43945C5.69187 6.17631 5.40523 7.08449 5.27832 8.03223C5.15992 8.91654 5.16008 10.0211 5.16016 11.3027V16.3125C5.1601 17.374 5.16027 18.6502 5.22754 19.5596C3.92032 19.0177 3 17.7249 3 16.2168V10.3789C2.99999 8.60799 3.00049 7.20531 3.14746 6.10742C3.29878 4.97738 3.61751 4.06213 4.33594 3.34082C5.05433 2.61968 5.96542 2.29937 7.09082 2.14746C8.18439 1.99988 9.58168 1.99999 11.3457 2H15.2402Z"/></svg>';
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".copy-btn");
    if (!btn) return;
    let text = btn.getAttribute("data-copy") || "";
    if (!text) {
      const block = btn.closest(".code-block") || document.getElementById(btn.getAttribute("data-copy-target") || "");
      const pre = block && (block.querySelector("pre") || block);
      if (pre) text = pre.innerText;
    }
    if (!text) return;
    const done = () => {
      btn.classList.add("copied");
      const prev = btn.innerHTML;
      btn.innerHTML = COPY_SVG + "Copied";
      setTimeout(() => {
        btn.classList.remove("copied");
        btn.innerHTML = prev;
      }, 1600);
    };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  });
  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); done(); } catch (_) { showToast("Copy failed — select manually"); }
    document.body.removeChild(ta);
  }

  /* Scroll reveal */
  const revEls = $$(".reveal");
  if (revEls.length) {
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            if (en.isIntersecting) {
              en.target.classList.add("in");
              io.unobserve(en.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: "0px 0px -30px 0px" }
      );
      revEls.forEach((el) => io.observe(el));
    } else {
      revEls.forEach((el) => el.classList.add("in"));
    }
  }

  /* GitHub releases helper (cached, offline-safe) */
  function fetchJSON(url, ttlMs) {
    try {
      const key = "orion_gh_" + url;
      const cached = JSON.parse(localStorage.getItem(key) || "null");
      if (cached && Date.now() - cached.t < ttlMs) return Promise.resolve(cached.v);
    } catch (_) {}
    return fetch(url, { headers: { Accept: "application/vnd.github+json" } }).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then((v) => {
      try { localStorage.setItem("orion_gh_" + url, JSON.stringify({ t: Date.now(), v: v })); } catch (_) {}
      return v;
    });
  }
  window.orionFetchJSON = fetchJSON;

  /* Point download buttons straight at the latest OrionUI.exe asset (no API rate limit needed) */
  $$("[data-ui-download]").forEach((a) => {
    a.setAttribute("href", "https://github.com/" + SITE_CONFIG.uiRepo + "/releases/latest/download/OrionUI.exe");
  });

  /* Docs: filter sidebar + Ctrl+K search + scrollspy */
  const docsSearch = $("#docsSearch");
  if (docsSearch) {
    docsSearch.addEventListener("input", () => {
      const q = docsSearch.value.trim().toLowerCase();
      $$(".vd-group").forEach((g) => {
        let visible = 0;
        $$(".vd-item", g).forEach((a) => {
          const hit = !q || a.textContent.toLowerCase().includes(q);
          a.style.display = hit ? "" : "none";
          if (hit) visible++;
        });
        g.style.display = visible ? "" : "none";
      });
    });
    docsSearch.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        docsSearch.value = "";
        docsSearch.dispatchEvent(new Event("input"));
        docsSearch.blur();
      }
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        docsSearch.focus();
        docsSearch.select();
      }
    });
  }

  const spyLinks = $$("[data-spy]");
  const docsMain = $(".vd-main");
  // Anchor landing offset used for deep links: html scroll-padding-top 92px + .vd-main .doc-sec scroll-margin-top 26px
  const DOCS_ANCHOR_OFFSET = 118;
  if (spyLinks.length) {
    const map = new Map();
    spyLinks.forEach((a) => {
      const id = (a.getAttribute("href") || "").slice(1);
      const sec = document.getElementById(id);
      if (sec) {
        if (!map.has(sec)) map.set(sec, []);
        map.get(sec).push(a);
      }
    });
    const sections = Array.from(map.keys());
    const updateSpy = () => {
      let current = null;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      if (atBottom) {
        current = sections[sections.length - 1];
      } else {
        sections.forEach((sec) => {
          if (sec.getBoundingClientRect().top <= 130) current = sec;
        });
      }
      if (!current) current = sections[0];
      spyLinks.forEach((a) => a.classList.remove("active"));
      if (current && map.get(current)) map.get(current).forEach((a) => a.classList.add("active"));
    };
    const obs = new IntersectionObserver(updateSpy, { rootMargin: "-80px 0px -60% 0px", threshold: [0, 1] });
    sections.forEach((sec) => obs.observe(sec));
    window.addEventListener("scroll", updateSpy, { passive: true });
    window.addEventListener("resize", updateSpy, { passive: true });
    window.addEventListener("hashchange", () => setTimeout(updateSpy, 60));
    updateSpy();
  }

  /* Docs deep links: webfont swap and late layout shifts move sections after the browser's first jump to #hash */
  if (docsMain) {
    const root = document.documentElement;
    let userMoved = false;
    const markMoved = () => { userMoved = true; };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((ev) =>
      window.addEventListener(ev, markMoved, { passive: true })
    );
    let alignTimer = 0;
    const alignHash = () => {
      if (userMoved || !location.hash || location.hash.length < 2) return;
      let id = location.hash.slice(1);
      try { id = decodeURIComponent(id); } catch (_) {}
      const target = document.getElementById(id);
      if (!target || !docsMain.contains(target)) return;
      const top = Math.max(0, Math.round(target.getBoundingClientRect().top + window.scrollY - DOCS_ANCHOR_OFFSET));
      const prev = root.style.scrollBehavior;
      root.style.scrollBehavior = "auto";
      window.scrollTo(0, top);
      root.style.scrollBehavior = prev;
    };
    const scheduleAlign = () => {
      clearTimeout(alignTimer);
      alignTimer = setTimeout(alignHash, 0);
    };
    window.addEventListener("load", scheduleAlign);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleAlign).catch(() => {});
    }
    if (document.fonts && document.fonts.addEventListener) {
      document.fonts.addEventListener("loadingdone", scheduleAlign);
    }
    if ("ResizeObserver" in window) {
      const started = Date.now();
      const ro = new ResizeObserver(() => {
        if (Date.now() - started > 5000) { ro.disconnect(); return; }
        scheduleAlign();
      });
      ro.observe(docsMain);
      setTimeout(() => ro.disconnect(), 6000);
    }
  }

  /* Changelog page — live auto-updating from GitHub Releases (ETag + polling) */
  const clList = $("#releaseList");
  if (clList) {
    const escHtml = esc;
    function inlineMd(s) {
      const links = [];
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, text, url) => {
        links.push('<a href="' + url + '" target="_blank" rel="noopener">' + text + "</a>");
        return "\u0000L" + (links.length - 1) + "\u0000";
      });
      s = s
        .replace(/`([^`]+)`/g, (_, c) => "<code>" + escHtml(c) + "</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(?<![\w="'(])(https?:\/\/[^\s<]+[^\s<.,;:)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
      s = s.replace(/\u0000L(\d+)\u0000/g, (_, i) => links[Number(i)]);
      return s;
    }
    function renderNotes(md) {
      if (!md || !md.trim()) {
        return '<p class="muted">See the full commit diff and assets on GitHub Releases.</p>';
      }
      const lines = md.split(/\r?\n/);
      let html = "";
      let inUl = false;
      const closeUl = () => { if (inUl) { html += "</ul>"; inUl = false; } };
      for (let raw of lines) {
        const line = raw.trimEnd();
        const t = line.trim();
        if (!t) { closeUl(); continue; }
        const ulm = t.match(/^[-*]\s+(.*)$/);
        if (ulm) {
          if (!inUl) { html += "<ul>"; inUl = true; }
          html += "<li>" + inlineMd(escHtml(ulm[1])) + "</li>";
        } else {
          closeUl();
          const hm = t.match(/^#{2,4}\s+(.*)$/);
          if (hm) html += '<p style="margin:14px 0 6px;color:#f3f4f7;font-weight:600">' + inlineMd(escHtml(hm[1])) + "</p>";
          else html += "<p>" + inlineMd(escHtml(t)) + "</p>";
        }
      }
      closeUl();
      return html;
    }

    const fmtDate = (iso) => {
      try {
        return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
      } catch (_) { return ""; }
    };
    const fmtTime = (ts) => {
      try {
        return new Date(ts).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
      } catch (_) { return ""; }
    };

    function normalize(repoKey, rel) {
      return {
        repo: repoKey,
        tag: rel.tag_name || "",
        title: rel.name || rel.tag_name || "",
        url: rel.html_url || "https://github.com",
        date: rel.published_at || "",
        body: rel.body || "",
        assets: (rel.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url })),
      };
    }

    const FALLBACK = [
      {
        repo: "emulator", tag: "v0.751.0.7511605", title: "Roblox 0.751.0.7511605 (version-52ce6b53b208434f)",
        url: "https://github.com/Orion-Executor/Emulator/releases/tag/v0.751.0.7511605",
        date: "2026-12-25T04:39:50Z",
        body: "- **Client Build:** `0.751.0.7511605`\n- **Client Version:** `version-52ce6b53b208434f`\n- **SHA-256 manifest:** `artifacts.sha256` (verified by release smoke test)",
        assets: [
          { name: "RobloxPlayerBeta.dll", url: "https://github.com/Orion-Executor/Emulator/releases/download/v0.751.0.7511605/RobloxPlayerBeta.dll" },
          { name: "emu.ini", url: "https://github.com/Orion-Executor/Emulator/releases/download/v0.751.0.7511605/emu.ini" },
          { name: "artifacts.sha256", url: "https://github.com/Orion-Executor/Emulator/releases/download/v0.751.0.7511605/artifacts.sha256" },
        ],
      },
      {
        repo: "module", tag: "v1.6.4", title: "Orion v1.6.4",
        url: "https://github.com/Orion-Executor/Module/releases/tag/v1.6.4",
        date: "2026-12-24T17:00:14Z",
        body: "## Updates\n- fix(module): hide internal UI in external mode, optimize idle rendering and move toasts to bottom-left\n- fix(module): stabilize Blox Fruits load and harden libs/core\n- fix(offsets): align fflags ClientVersion with live client version-c1f9d027352b4852",
        assets: [
          { name: "Orion-v1.6.4-x64.zip", url: "https://github.com/Orion-Executor/Module/releases/download/v1.6.4/Orion-v1.6.4-x64.zip" },
          { name: "Module.dll", url: "https://github.com/Orion-Executor/Module/releases/download/v1.6.4/Module.dll" },
          { name: "SHA256SUMS.txt", url: "https://github.com/Orion-Executor/Module/releases/download/v1.6.4/SHA256SUMS.txt" },
        ],
      },
      {
        repo: "module", tag: "v1.6.3", title: "Orion v1.6.3",
        url: "https://github.com/Orion-Executor/Module/releases/tag/v1.6.3",
        date: "2026-12-24T13:56:16Z",
        body: "## Highlights\n- feat(ui): BlazeUI frosted-glass internal overlay with 12 themes, LocalPlayer card, Monaco push and Solar icons\n- perf(explorer,remote-spy): direct-memory tree scan, C++ spy watcher and Vanilla icon pack\n- fix(ui): repair tab close, ScriptHub thumbnails and Monaco flicker; remove ImGui drop shadows\n- fix(filesystem): make custom asset publishing exception-safe (#67)\n- fix(health): keep explicit component failures failed (#65)",
        assets: [
          { name: "Orion-v1.6.3-x64.zip", url: "https://github.com/Orion-Executor/Module/releases/download/v1.6.3/Orion-v1.6.3-x64.zip" },
        ],
      },
      {
        repo: "ui", tag: "v1.0.2", title: "OrionUI v1.0.2",
        url: "https://github.com/Orion-Executor/UI/releases/tag/v1.0.2",
        date: "2026-12-23T19:03:48Z",
        body: "Latest desktop release. Standalone `OrionUI.exe` (Win32 + WebView2) with automatic module and emulator installation into Roblox, tabbed Luau editor, ScriptBlox browser, Accounts manager, Instances view and Settings emulator flags.\n- See `SHA256SUMS.txt` on the release page for checksum verification.",
        assets: [
          { name: "OrionUI.exe", url: "https://github.com/Orion-Executor/UI/releases/download/v1.0.2/OrionUI.exe" },
          { name: "SHA256SUMS.txt", url: "https://github.com/Orion-Executor/UI/releases/download/v1.0.2/SHA256SUMS.txt" },
        ],
      },
      {
        repo: "ui", tag: "v1.0.1", title: "OrionUI v1.0.1",
        url: "https://github.com/Orion-Executor/UI/releases/tag/v1.0.1",
        date: "2026-12-23T15:42:48Z",
        body: "- Bump desktop UI release from 1.0.0 to 1.0.1 with packaging and installer updates.",
        assets: [
          { name: "OrionUI.exe", url: "https://github.com/Orion-Executor/UI/releases/download/v1.0.1/OrionUI.exe" },
        ],
      },
      {
        repo: "ui", tag: "v1.0.0", title: "OrionUI v1.0.0",
        url: "https://github.com/Orion-Executor/UI/releases/tag/v1.0.0",
        date: "2026-12-22T18:44:51Z",
        body: "- Initial public OrionUI desktop release for Windows 10 / 11 x64.",
        assets: [
          { name: "OrionUI.exe", url: "https://github.com/Orion-Executor/UI/releases/download/v1.0.0/OrionUI.exe" },
        ],
      },
    ];

    const POLL_MS = 45000;          // check GitHub every 45s (ETag 304 responses are free)
    const STALE_MS = 12000;         // on tab focus, refresh if last check is older than this
    const CACHE_PREFIX = "orion_cl_v2_";
    const REPOS = [
      { key: "ui", slug: SITE_CONFIG.uiRepo },
      { key: "module", slug: SITE_CONFIG.moduleRepo },
      { key: "emulator", slug: SITE_CONFIG.emulatorRepo },
    ];
    const REPO_META = {
      ui: { label: "Desktop UI", slug: SITE_CONFIG.uiRepo },
      module: { label: "Module", slug: SITE_CONFIG.moduleRepo },
      emulator: { label: "Emulator", slug: SITE_CONFIG.emulatorRepo },
    };

    let currentFilter = "all";
    let latestItems = FALLBACK;
    let latestKey = "";
    let lastUpdated = 0;
    let lastCheckAt = 0;
    let rateLimitedUntil = 0;
    let refreshing = false;
    let firstNetworkDone = false;
    const seenKeys = new Set(FALLBACK.map((r) => r.repo + "|" + r.tag));

    const DL_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path fill="currentColor" d="M12.5535 16.5061C12.4114 16.6615 12.2106 16.75 12 16.75C11.7894 16.75 11.5886 16.6615 11.4465 16.5061L7.44648 12.1311C7.16698 11.8254 7.18822 11.351 7.49392 11.0715C7.79963 10.792 8.27402 10.8132 8.55352 11.1189L11.25 14.0682V3C11.25 2.58579 11.5858 2.25 12 2.25C12.4142 2.25 12.75 2.58579 12.75 3V14.0682L15.4465 11.1189C15.726 10.8132 16.2004 10.792 16.5061 11.0715C16.8118 11.351 16.833 11.8254 16.5535 12.1311L12.5535 16.5061Z"/><path fill="currentColor" d="M3.75 15C3.75 14.5858 3.41422 14.25 3 14.25C2.58579 14.25 2.25 14.5858 2.25 15V15.0549C2.24998 16.4225 2.24996 17.5248 2.36652 18.3918C2.48754 19.2919 2.74643 20.0497 3.34835 20.6516C3.95027 21.2536 4.70814 21.5125 5.60825 21.6335C6.47522 21.75 7.57754 21.75 8.94513 21.75H15.0549C16.4225 21.75 17.5248 21.75 18.3918 21.6335C19.2919 21.5125 20.0497 21.2536 20.6517 20.6516C21.2536 20.0497 21.5125 19.2919 21.6335 18.3918C21.75 17.5248 21.75 16.4225 21.75 15.0549V15C21.75 14.5858 21.4142 14.25 21 14.25C20.5858 14.25 20.25 14.5858 20.25 15C20.25 16.4354 20.2484 17.4365 20.1469 18.1919C20.0482 18.9257 19.8678 19.3142 19.591 19.591C19.3142 19.8678 18.9257 20.0482 18.1919 20.1469C17.4365 20.2484 16.4354 20.25 15 20.25H9C7.56459 20.25 6.56347 20.2484 5.80812 20.1469C5.07435 20.0482 4.68577 19.8678 4.40901 19.591C4.13225 19.3142 3.9518 18.9257 3.85315 18.1919C3.75159 17.4365 3.75 16.4354 3.75 15Z"/></svg>';

    function readCache(repo) {
      try {
        const c = JSON.parse(localStorage.getItem(CACHE_PREFIX + repo) || "null");
        return c && Array.isArray(c.data) && c.data.length ? c : null;
      } catch (_) { return null; }
    }
    function writeCache(repo, etag, data) {
      try {
        localStorage.setItem(CACHE_PREFIX + repo, JSON.stringify({ etag: etag || "", data: data, ts: Date.now() }));
      } catch (_) {}
    }

    function renderList(items, freshKeys) {
      const filtered = items.filter((it) => currentFilter === "all" || it.repo === currentFilter);
      if (!filtered.length) {
        clList.innerHTML = '<p class="muted">No releases in this filter yet.</p>';
        return;
      }
      clList.innerHTML = filtered.map((r) => {
        const meta = REPO_META[r.repo] || REPO_META.module;
        const repoLabel = meta.label;
        const repoSlug = meta.slug;
        const assetHtml = (r.assets || []).filter((a) => !/\.sig$/i.test(a.name)).slice(0, 4).map((a) =>
          '<a class="asset-chip" href="' + escHtml(a.url) + '" target="_blank" rel="noopener">' + DL_SVG + escHtml(a.name) + "</a>"
        ).join("");
        const isFresh = freshKeys && freshKeys.has(r.repo + "|" + r.tag);
        return (
          '<article class="release-item' + (isFresh ? " fresh" : "") + '">' +
            '<div class="release-meta">' +
              '<span class="release-ver-badge ' + r.repo + '">' + escHtml(r.tag) + "</span>" +
              '<span class="r-date">' + escHtml(fmtDate(r.date)) + "</span>" +
              '<a class="r-src" href="' + escHtml(r.url) + '" target="_blank" rel="noopener">' + escHtml(repoLabel) + " on GitHub</a>" +
            "</div>" +
            '<div class="release-body">' +
              "<h3>" + escHtml(r.title) + "</h3>" +
              '<div class="mono muted" style="font-size:11.5px;margin-bottom:8px">' + escHtml(repoSlug) + " · GitHub Release</div>" +
              renderNotes(r.body) +
              (assetHtml ? '<div class="release-assets">' + assetHtml + "</div>" : "") +
            "</div>" +
          "</article>"
        );
      }).join("");
    }

    const statusEl = $("#clStatus");
    const statusText = $("#clStatusText") || statusEl;
    const refreshBtn = $("#clRefresh");
    function setStatus(kind, text) {
      if (!statusEl) return;
      statusEl.classList.remove("live", "warn", "err");
      if (kind) statusEl.classList.add(kind);
      if (statusText) statusText.textContent = text;
    }

    function applyItems(items, freshKeys) {
      const sorted = items.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const key = JSON.stringify(sorted.map((r) => [r.repo, r.tag, r.title, r.date, r.body, (r.assets || []).length]));
      if (key === latestKey) {
        latestItems = sorted;
        return false;
      }
      latestKey = key;
      latestItems = sorted;
      renderList(sorted, freshKeys);
      return true;
    }

    async function fetchRepo(repo) {
      const url = "https://api.github.com/repos/" + repo.slug + "/releases?per_page=15";
      const cache = readCache(repo.key);
      const headers = { Accept: "application/vnd.github+json" };
      if (cache && cache.etag) headers["If-None-Match"] = cache.etag;
      let res;
      try {
        res = await fetch(url, { headers: headers, cache: "no-store" });
      } catch (err) {
        if (cache) return { key: repo.key, data: cache.data, cached: true, offline: true };
        throw err;
      }
      if (res.status === 304 && cache) {
        writeCache(repo.key, cache.etag, cache.data);
        return { key: repo.key, data: cache.data, notModified: true };
      }
      if (res.status === 403 || res.status === 429) {
        const reset = Number(res.headers.get("X-RateLimit-Reset") || 0);
        if (reset) rateLimitedUntil = reset * 1000;
        else rateLimitedUntil = Date.now() + 10 * 60 * 1000;
        if (cache) return { key: repo.key, data: cache.data, cached: true, rateLimited: true };
        const rl = new Error("rate limited");
        rl.rateLimited = true;
        throw rl;
      }
      if (!res.ok) {
        if (cache) return { key: repo.key, data: cache.data, cached: true, offline: true };
        throw new Error("HTTP " + res.status);
      }
      const arr = await res.json();
      const data = (Array.isArray(arr) ? arr : []).map((r) => normalize(repo.key, r));
      writeCache(repo.key, res.headers.get("ETag") || "", data);
      return { key: repo.key, data: data };
    }

    async function refresh(manual) {
      if (refreshing) return;
      if (!manual && Date.now() < rateLimitedUntil) {
        setStatus("warn", "Rate limited · next check " + fmtTime(rateLimitedUntil));
        return;
      }
      refreshing = true;
      if (manual && refreshBtn) refreshBtn.classList.add("spinning");
      if (manual) setStatus("", "Checking…");
      try {
        const results = await Promise.allSettled(REPOS.map((r) => fetchRepo(r)));
        lastCheckAt = Date.now();
        const merged = [];
        let ok = 0;
        let offline = false;
        let rateLimited = false;
        let anyFresh = false;
        const nextSeen = new Set();
        results.forEach((r) => {
          if (r.status !== "fulfilled") {
            if (r.reason && r.reason.rateLimited) rateLimited = true;
            return;
          }
          ok++;
          if (r.value.offline) offline = true;
          if (r.value.rateLimited) rateLimited = true;
          for (const item of r.value.data) {
            merged.push(item);
            const k = item.repo + "|" + item.tag;
            nextSeen.add(k);
            if (firstNetworkDone && !seenKeys.has(k)) anyFresh = true;
          }
        });
        if (ok === 0) {
          if (rateLimited) {
            setStatus("warn", "Rate limited · showing bundled notes · next check " + fmtTime(rateLimitedUntil || Date.now() + 600000));
          } else if (firstNetworkDone) {
            setStatus("err", "GitHub unreachable · showing cached notes");
          } else {
            setStatus("err", "Offline notes · GitHub unreachable");
          }
          return;
        }
        const freshKeys = new Set();
        if (firstNetworkDone) {
          nextSeen.forEach((k) => { if (!seenKeys.has(k)) freshKeys.add(k); });
        }
        const changed = applyItems(merged, freshKeys);
        if (changed || firstNetworkDone || manual) lastUpdated = Date.now();
        firstNetworkDone = true;
        nextSeen.forEach((k) => seenKeys.add(k));
        if (rateLimited) {
          setStatus("warn", "Rate limited · showing cached releases");
        } else if (offline) {
          setStatus("warn", "Offline · cached releases · " + fmtTime(lastUpdated));
        } else if (anyFresh) {
          setStatus("live", "New release found · updated " + fmtTime(lastUpdated));
        } else {
          setStatus("live", "Auto-updating · checked " + fmtTime(lastUpdated || Date.now()));
        }
      } finally {
        refreshing = false;
        if (refreshBtn) refreshBtn.classList.remove("spinning");
      }
    }

    // Instant paint from cache (or bundled notes), then revalidate immediately.
    const cached = REPOS.map((r) => readCache(r.key)).filter(Boolean);
    if (cached.length) {
      const merged = [];
      cached.forEach((c) => c.data.forEach((it) => merged.push(it)));
      if (merged.length) {
        applyItems(merged, null);
        lastUpdated = Math.max.apply(null, cached.map((c) => c.ts || 0));
        setStatus("", "Cached · checking GitHub…");
      }
    }
    if (!latestKey) {
      applyItems(FALLBACK, null);
      setStatus("", "Checking GitHub Releases…");
    }

    $$(".cl-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentFilter = btn.getAttribute("data-filter");
        $$(".cl-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderList(latestItems, null);
      });
    });

    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => {
        rateLimitedUntil = 0;
        refresh(true);
      });
    }

    // Revalidate right after paint so new releases show without a reload.
    setTimeout(() => refresh(false), 60);

    // Background polling while the tab is visible; ETag 304s do not count against GitHub's rate limit.
    setInterval(() => {
      if (!document.hidden && Date.now() - lastCheckAt >= POLL_MS - 2000) refresh(false);
    }, POLL_MS);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && Date.now() - lastCheckAt > STALE_MS) refresh(false);
    });
    window.addEventListener("online", () => refresh(false));
    window.addEventListener("focus", () => {
      if (Date.now() - lastCheckAt > STALE_MS) refresh(false);
    });
  }
})();
