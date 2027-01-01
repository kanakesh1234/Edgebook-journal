/* SERVER-ONLY module — builds minimal, level-9 deflated per-browser Extension ZIPs. */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { crc32 } from "../zip";

export type ExtensionBrowser = "safari" | "chrome" | "brave" | "edge";

export const EXTENSION_BROWSERS: readonly ExtensionBrowser[] = [
  "chrome",
  "brave",
  "edge",
  "safari",
] as const;

export function isExtensionBrowser(v: string | null | undefined): v is ExtensionBrowser {
  return !!v && (EXTENSION_BROWSERS as readonly string[]).includes(v);
}

const SKIP_FILES = new Set([".DS_Store", "offscreen.html", "offscreen.js"]);

/* ------------------------------------------------------------------ */
/*  Safe zero-dependency JS / CSS / JSON minifiers                     */
/* ------------------------------------------------------------------ */

const REGEX_PREV_KEYWORDS = new Set([
  "return", "throw", "case", "delete", "void", "typeof", "instanceof", "in", "of", "new", "yield", "await", "else",
]);

/**
 * Strips // and /* comments plus redundant leading indentation and blank lines
 * while preserving strings, template literals, and regex literals verbatim.
 */
export function minifyJs(src: string): string {
  const n = src.length;
  let out = "";
  let i = 0;
  // Track whether the next '/' starts a regex literal rather than division.
  let canRegex = true;
  let lastWord = "";
  let braceStack: Array<"block" | "template"> = [];

  const updateLastWord = (ch: string) => {
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord += ch;
    } else {
      lastWord = "";
    }
  };

  while (i < n) {
    const ch = src[i]!;
    const next = src[i + 1];

    // Line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }

    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }

    // String literal (' or ")
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i]!;
        out += c;
        i++;
        if (c === "\\") {
          if (i < n) { out += src[i]!; i++; }
          continue;
        }
        if (c === quote) break;
      }
      canRegex = false;
      lastWord = "";
      continue;
    }

    // Template literal (`...`)
    if (ch === "`") {
      out += ch;
      i++;
      while (i < n) {
        const c = src[i]!;
        if (c === "\\") {
          out += c;
          i++;
          if (i < n) { out += src[i]!; i++; }
          continue;
        }
        if (c === "$" && src[i + 1] === "{") {
          out += "${";
          i += 2;
          braceStack.push("template");
          canRegex = true;
          lastWord = "";
          break;
        }
        out += c;
        i++;
        if (c === "`") {
          canRegex = false;
          lastWord = "";
          break;
        }
      }
      continue;
    }

    // Resume template literal after closing }
    if (ch === "}" && braceStack[braceStack.length - 1] === "template") {
      braceStack.pop();
      out += "}";
      i++;
      while (i < n) {
        const c = src[i]!;
        if (c === "\\") {
          out += c;
          i++;
          if (i < n) { out += src[i]!; i++; }
          continue;
        }
        if (c === "$" && src[i + 1] === "{") {
          out += "${";
          i += 2;
          braceStack.push("template");
          canRegex = true;
          lastWord = "";
          break;
        }
        out += c;
        i++;
        if (c === "`") {
          canRegex = false;
          lastWord = "";
          break;
        }
      }
      continue;
    }

    // Regex literal
    if (ch === "/" && canRegex) {
      out += ch;
      i++;
      let inClass = false;
      while (i < n) {
        const c = src[i]!;
        out += c;
        i++;
        if (c === "\\") {
          if (i < n) { out += src[i]!; i++; }
          continue;
        }
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
      }
      while (i < n && /[a-z]/i.test(src[i]!)) {
        out += src[i]!;
        i++;
      }
      canRegex = false;
      lastWord = "";
      continue;
    }

    if (ch === "{") braceStack.push("block");
    else if (ch === "}" && braceStack.length > 0) braceStack.pop();

    out += ch;
    i++;

    if (!/\s/.test(ch)) {
      if (/[A-Za-z0-9_$]/.test(ch)) {
        updateLastWord(ch);
        canRegex = REGEX_PREV_KEYWORDS.has(lastWord);
      } else {
        if (lastWord && REGEX_PREV_KEYWORDS.has(lastWord)) {
          // handled above
        }
        lastWord = "";
        canRegex = ch !== ")" && ch !== "]";
      }
    } else if (lastWord && REGEX_PREV_KEYWORDS.has(lastWord)) {
      canRegex = true;
    }
  }

  // Trim indentation, trailing whitespace, and blank lines without breaking ASI.
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/**
 * Safely strips CSS comments and blank/indented lines WITHOUT altering selectors,
 * combinators (like descendant spaces before `:where`), or `calc(...)` expressions.
 */
export function minifyCss(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/* ------------------------------------------------------------------ */
/*  Level-9 PKZIP builder (supports Unix executable mode for .sh)      */
/* ------------------------------------------------------------------ */

interface ZipFile {
  path: string;
  data: Uint8Array;
  executable?: boolean;
}

const ALREADY_COMPRESSED = /\.(?:png|jpe?g|webp|gif|zip|gz|icns)$/i;

function buildLevel9Zip(files: ZipFile[]): Buffer {
  const enc = new TextEncoder();
  const records: Array<{
    nameBytes: Uint8Array;
    method: number;
    crc: number;
    compressed: Uint8Array;
    rawSize: number;
    offset: number;
    executable: boolean;
  }> = [];
  const parts: Uint8Array[] = [];
  let offset = 0;

  // Deterministic DOS timestamp (2026-01-01 00:00)
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const f of files) {
    const clean = f.path.replace(/\\/g, "/").replace(/^\/+/, "");
    const nameBytes = enc.encode(clean);
    const raw = f.data;
    const crc = crc32(raw);

    let method = 0;
    let payload = raw;
    if (raw.byteLength >= 48 && !ALREADY_COMPRESSED.test(clean)) {
      const deflated = zlib.deflateRawSync(raw, { level: 9 });
      if (deflated.byteLength < raw.byteLength) {
        method = 8;
        payload = deflated;
      }
    }

    const lh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, raw.byteLength, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    records.push({
      nameBytes,
      method,
      crc,
      compressed: payload,
      rawSize: raw.byteLength,
      offset,
      executable: Boolean(f.executable),
    });
    parts.push(lh, payload);
    offset += lh.byteLength + payload.byteLength;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const r of records) {
    const cd = new Uint8Array(46 + r.nameBytes.byteLength);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, (3 << 8) | 20, true); // Unix attributes
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, r.method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, r.crc, true);
    cv.setUint32(20, r.compressed.byteLength, true);
    cv.setUint32(24, r.rawSize, true);
    cv.setUint16(28, r.nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    const unixMode = r.executable ? 0o100755 : 0o100644;
    cv.setUint32(38, (unixMode << 16) >>> 0, true);
    cv.setUint32(42, r.offset, true);
    cd.set(r.nameBytes, 46);
    parts.push(cd);
    cdSize += cd.byteLength;
    offset += cd.byteLength;
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, records.length, true);
  ev.setUint16(10, records.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);
  parts.push(eocd);

  return Buffer.concat(parts);
}

/* ------------------------------------------------------------------ */
/*  Extension packaging per browser                                    */
/* ------------------------------------------------------------------ */

function rootDir(): string {
  return path.join(process.cwd(), "safari-extension");
}

function readMinifiedExtensionFiles(browser: ExtensionBrowser): ZipFile[] {
  const extDir = path.join(rootDir(), "extension");
  const out: ZipFile[] = [];

  const rawManifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")) as Record<string, unknown>;
  const manifest: Record<string, unknown> = { ...rawManifest };

  // Strip local-dev localhost entries from downloadable production ZIPs
  if (Array.isArray(manifest.host_permissions)) {
    manifest.host_permissions = manifest.host_permissions.filter(
      (p) => typeof p === "string" && !/^http:\/\/localhost:\d+/i.test(p),
    );
  }
  if (Array.isArray(manifest.content_scripts)) {
    manifest.content_scripts = manifest.content_scripts.map((cs) => {
      if (!cs || typeof cs !== "object") return cs;
      const entry = { ...(cs as Record<string, unknown>) };
      if (Array.isArray(entry.matches)) {
        entry.matches = entry.matches.filter(
          (m) => typeof m === "string" && !/^http:\/\/localhost:\d+/i.test(m),
        );
      }
      return entry;
    });
  }

  if (browser !== "safari") {
    // Keep crisp toolbar & extension-manager icons; omit oversized 256/512 PNGs to minimize ZIP size.
    manifest.icons = {
      "48": "icons/icon-48.png",
      "96": "icons/icon-96.png",
      "128": "icons/icon-128.png",
    };
  }

  out.push({ path: "manifest.json", data: Buffer.from(JSON.stringify(manifest), "utf8") });

  const scripts = [
    "background.js",
    "content-relay.js",
    "edgebook-sync.js",
    "dashboard.js",
    "popup.js",
    "core/event-model.js",
    "core/debug-log.js",
    "core/reconciler.js",
    "core/trade-builder.js",
    "core/psychology-engine.js",
    "core/post-exit-tracker.js",
    "core/trade-analytics.js",
    "core/journal-writer.js",
    "core/connection-doctor.js",
    "adapters/config-tradingview.js",
    "adapters/config-vestmarkets.js",
    "adapters/tradingview-adapter.js",
    "adapters/vestmarkets-adapter.js",
  ];
  for (const name of scripts) {
    const raw = fs.readFileSync(path.join(extDir, name), "utf8");
    out.push({ path: name, data: Buffer.from(minifyJs(raw), "utf8") });
  }

  const htmlFiles = ["dashboard.html", "popup.html"];
  for (const name of htmlFiles) {
    const rawHtml = fs.readFileSync(path.join(extDir, name), "utf8");
    out.push({ path: name, data: Buffer.from(rawHtml, "utf8") });
  }

  const cssFiles = ["design-tokens.css", "dashboard.css"];
  for (const name of cssFiles) {
    const rawCss = fs.readFileSync(path.join(extDir, name), "utf8");
    out.push({ path: name, data: Buffer.from(minifyCss(rawCss), "utf8") });
  }

  const iconFiles = browser === "safari"
    ? ["icon-48.png", "icon-96.png", "icon-128.png", "icon-256.png", "icon-512.png"]
    : ["icon-48.png", "icon-96.png", "icon-128.png"];
  for (const ic of iconFiles) {
    out.push({ path: `icons/${ic}`, data: fs.readFileSync(path.join(extDir, "icons", ic)) });
  }

  return out;
}

function walkDir(dir: string, base: string, collect: ZipFile[]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_FILES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    const rel = path.posix.join(base, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, rel, collect);
    } else if (entry.isFile()) {
      let data: Uint8Array = fs.readFileSync(full);
      if (entry.name.endsWith(".js")) data = Buffer.from(minifyJs(Buffer.from(data).toString("utf8")), "utf8");
      else if (entry.name.endsWith(".css")) data = Buffer.from(minifyCss(Buffer.from(data).toString("utf8")), "utf8");
      else if (entry.name.endsWith(".json")) {
        try {
          data = Buffer.from(JSON.stringify(JSON.parse(Buffer.from(data).toString("utf8"))), "utf8");
        } catch { /* keep raw if non-strict JSON */ }
      }
      collect.push({ path: rel, data, executable: entry.name.endsWith(".sh") });
    }
  }
}

const zipCache = new Map<ExtensionBrowser, Buffer>();

export function buildExtensionZip(browser: ExtensionBrowser): { filename: string; bytes: Buffer } {
  const filename = `edgebook-quick-plan-${browser}.zip`;
  const cached = zipCache.get(browser);
  if (cached) return { filename, bytes: cached };

  const folderPrefix = `edgebook-quick-plan-${browser}`;
  const files: ZipFile[] = [];

  if (browser === "safari") {
    const baseDir = rootDir();
    const extFiles = readMinifiedExtensionFiles("safari");
    for (const f of extFiles) {
      files.push({ path: `${folderPrefix}/extension/${f.path}`, data: f.data });
    }
    const macosDir = path.join(baseDir, "macos-app");
    if (fs.existsSync(macosDir)) {
      const macFiles: ZipFile[] = [];
      walkDir(macosDir, `${folderPrefix}/macos-app`, macFiles);
      // Skip raw Resources copy in macos-app; install.sh rsyncs extension/ into Resources before building.
      for (const mf of macFiles) {
        if (mf.path.includes("/Edgebook Quick Plan Extension/Resources/")) continue;
        files.push(mf);
      }
      for (const f of extFiles) {
        files.push({
          path: `${folderPrefix}/macos-app/Edgebook Quick Plan/Edgebook Quick Plan Extension/Resources/${f.path}`,
          data: f.data,
        });
      }
    }
    const installPath = path.join(baseDir, "install.sh");
    if (fs.existsSync(installPath)) {
      files.push({ path: `${folderPrefix}/install.sh`, data: fs.readFileSync(installPath), executable: true });
    }
    const readmePath = path.join(baseDir, "README.md");
    if (fs.existsSync(readmePath)) {
      files.push({ path: `${folderPrefix}/README.md`, data: fs.readFileSync(readmePath) });
    }
  } else {
    for (const f of readMinifiedExtensionFiles(browser)) {
      files.push({ path: `${folderPrefix}/${f.path}`, data: f.data });
    }
  }

  const bytes = buildLevel9Zip(files);
  zipCache.set(browser, bytes);
  return { filename, bytes };
}

export function getExtensionMetadata(): Array<{ browser: ExtensionBrowser; filename: string; sizeBytes: number }> {
  return EXTENSION_BROWSERS.map((browser) => {
    const { filename, bytes } = buildExtensionZip(browser);
    return { browser, filename, sizeBytes: bytes.byteLength };
  });
}
