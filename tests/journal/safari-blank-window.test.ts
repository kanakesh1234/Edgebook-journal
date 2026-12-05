import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";

// Regression test: Safari blank-window fix (flex iframe sizing + bridge-ready load lifecycle)
{
  const cssPaths = [
    path.resolve("safari-extension/extension/tradingview-overlay.css"),
    path.resolve("safari-extension/macos-app/Edgebook Quick Plan/Edgebook Quick Plan Extension/Resources/tradingview-overlay.css"),
  ];
  for (const cssPath of cssPaths) {
    const css = fs.readFileSync(cssPath, "utf8");
    const bodyMatch = /\.eb-qp-body\s*\{([^}]*)\}/.exec(css);
    const iframeMatch = /\.eb-qp-iframe\s*\{([^}]*)\}/.exec(css);
    assert.ok(bodyMatch, `Missing .eb-qp-body rule in ${cssPath}`);
    assert.ok(iframeMatch, `Missing .eb-qp-iframe rule in ${cssPath}`);
    assert.ok(/display:\s*flex\s*;/.test(bodyMatch[1]), ".eb-qp-body must set display: flex");
    assert.ok(/flex-direction:\s*column\s*;/.test(bodyMatch[1]), ".eb-qp-body must set flex-direction: column");
    assert.ok(/flex:\s*1\s+1\s+0\s*;/.test(bodyMatch[1]), ".eb-qp-body must set flex: 1 1 0");
    assert.ok(/min-height:\s*0\s*;/.test(bodyMatch[1]), ".eb-qp-body must set min-height: 0");
    assert.ok(/display:\s*block\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set display: block");
    assert.ok(/flex:\s*1\s+1\s+auto\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set flex: 1 1 auto");
    assert.ok(/width:\s*100%\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set width: 100%");
    assert.ok(/height:\s*100%\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set height: 100%");
    assert.ok(/min-height:\s*0\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set min-height: 0");
    assert.ok(/border:\s*0\s*;/.test(iframeMatch[1]), ".eb-qp-iframe must set border: 0");
  }

  const overlayCode = fs.readFileSync(path.resolve("safari-extension/extension/tradingview-overlay.js"), "utf8");
  assert.ok(overlayCode.includes('iframeEl.addEventListener("error"'), "overlay must handle iframe error event");
  assert.ok(!/iframeEl\.addEventListener\("load"[\s\S]{0,160}setLoad\("ready"\)/.test(overlayCode), "iframe load alone must not set data-load=ready");
  assert.ok(/case "edgebook:bridge-ready":[\s\S]{0,160}setLoad\("ready"\)/.test(overlayCode), "bridge-ready must set data-load=ready");

  console.log("[TEST] safari-blank-window.test.ts passed");
}
