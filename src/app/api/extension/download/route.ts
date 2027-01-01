import { NextResponse } from "next/server";
import {
  buildExtensionZip,
  getExtensionMetadata,
  isExtensionBrowser,
  type ExtensionBrowser,
} from "@/lib/server/extension-zip";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

function detectBrowserFromUa(ua: string): ExtensionBrowser {
  if (/Edg\//i.test(ua)) return "edge";
  if (/Brave\//i.test(ua)) return "brave";
  if (/Chrome\/|Chromium\//i.test(ua)) return "chrome";
  if (/Safari\//i.test(ua)) return "safari";
  return /Macintosh|Mac OS/i.test(ua) ? "safari" : "chrome";
}

/**
 * Public extension download endpoint (no login required).
 *   GET /api/extension/download?meta=1          -> JSON sizes per browser
 *   GET /api/extension/download?browser=chrome  -> compressed PKZIP download
 */
export async function GET(request: Request) {
  if (rateLimited(`ext-download:${clientKey(request)}`, 30, 60_000)) return tooManyRequestsResponse(60);

  const url = new URL(request.url);
  if (url.searchParams.get("meta") === "1") {
    return NextResponse.json(
      { browsers: getExtensionMetadata() },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  }

  const rawBrowser = url.searchParams.get("browser")?.toLowerCase();
  const browser: ExtensionBrowser = isExtensionBrowser(rawBrowser)
    ? rawBrowser
    : detectBrowserFromUa(request.headers.get("user-agent") || "");

  const { filename, bytes } = buildExtensionZip(browser);
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=3600",
    },
  });
}
