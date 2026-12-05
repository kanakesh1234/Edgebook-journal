import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const read = (rel: string) => fs.readFileSync(path.resolve(rel), "utf8");

function run() {
  const planFlow = read("src/components/journal/plan-trade-flow.tsx");
  const stopTrailCard = read("src/components/journal/stop-trail-card.tsx");
  const embedBridge = read("src/lib/embed-bridge.ts");
  const entryDetail = read("src/components/journal/entry-detail-modal.tsx");
  const lightbox = read("src/components/ui/lightbox.tsx");
  const friendView = read("src/components/friends/friend-journal-view.tsx");
  const storage = read("src/lib/services/storage.ts");
  const driveVideoRoute = read("src/app/api/drive/video/[videoId]/route.ts");
  const friendVideoRoute = read("src/app/api/friends/media/video/[videoId]/route.ts");

  const extDirs = [
    "safari-extension/extension",
    "safari-extension/macos-app/Edgebook Quick Plan/Edgebook Quick Plan Extension/Resources",
  ];

  // 1. New trades cannot start screen recording (Quick Plan, extension, and upload API)
  assert.ok(!planFlow.includes("VideoRecorderPanel"), "Quick Plan must not render VideoRecorderPanel");
  assert.ok(!planFlow.includes("getDisplayMedia"), "Quick Plan must not invoke getDisplayMedia");
  assert.ok(!planFlow.includes("MediaRecorder"), "Quick Plan must not instantiate MediaRecorder");
  assert.ok(!planFlow.includes("toggleRecording"), "Quick Plan must not define toggleRecording");
  assert.ok(!planFlow.includes("edgebook:toggle-recording"), "Quick Plan must not emit toggle-recording messages");
  assert.ok(!planFlow.includes("subscribeEmbedVideos"), "Quick Plan must not subscribe to embed videos");
  assert.ok(!stopTrailCard.includes("VideoRecorderPanel"), "stop-trail-card must not export VideoRecorderPanel");
  assert.ok(!embedBridge.includes("toggle-screen-recording"), "embed-bridge must not forward toggle-screen-recording hotkey");
  assert.ok(!embedBridge.includes("edgebook:recorded-video"), "embed-bridge must not handle recorded-video messages");
  assert.ok(!embedBridge.includes("subscribeEmbedVideos"), "embed-bridge must not export subscribeEmbedVideos");

  for (const dir of extDirs) {
    const manifest = JSON.parse(read(`${dir}/manifest.json`)) as {
      permissions?: string[];
      commands?: Record<string, unknown>;
    };
    assert.ok(!manifest.permissions?.includes("tabCapture"), `${dir}/manifest.json must not request tabCapture`);
    assert.ok(!manifest.permissions?.includes("offscreen"), `${dir}/manifest.json must not request offscreen`);
    assert.ok(!manifest.commands?.["toggle-screen-recording"], `${dir}/manifest.json must not register toggle-screen-recording`);
    assert.ok(Boolean(manifest.commands?.["capture-clean-chart"]), `${dir}/manifest.json must preserve capture-clean-chart`);

    const bg = read(`${dir}/background.js`);
    assert.ok(!bg.includes("toggle-screen-recording"), `${dir}/background.js must not handle toggle-screen-recording`);
    assert.ok(!bg.includes("EDGEBOOK_TAB_CAPTURE_START"), `${dir}/background.js must not handle tab capture`);
    assert.ok(!bg.includes("ensureOffscreenDoc"), `${dir}/background.js must not create offscreen recording docs`);
    assert.ok(bg.includes("EDGEBOOK_CAPTURE_REQUEST"), `${dir}/background.js must preserve screenshot capture`);

    const overlay = read(`${dir}/tradingview-overlay.js`);
    assert.ok(!overlay.includes("recordingControl"), `${dir}/tradingview-overlay.js must not render recordingControl`);
    assert.ok(!overlay.includes("Record screen"), `${dir}/tradingview-overlay.js must not show Record screen UI`);
    assert.ok(!overlay.includes("toggle-screen-recording"), `${dir}/tradingview-overlay.js must not bind recording shortcut`);
    assert.ok(!overlay.includes("MediaRecorder"), `${dir}/tradingview-overlay.js must not use MediaRecorder`);
    assert.ok(!overlay.includes("getDisplayMedia"), `${dir}/tradingview-overlay.js must not call getDisplayMedia`);
    assert.ok(!overlay.includes("edgebook:recorded-video"), `${dir}/tradingview-overlay.js must not post recorded videos`);
  }

  // Upload endpoints must reject new recordings with 410 Gone
  assert.ok(driveVideoRoute.includes("export async function POST("), "POST /api/drive/video/[videoId] handler must exist");
  assert.ok(driveVideoRoute.includes("export async function PUT("), "PUT /api/drive/video/[videoId] handler must exist");
  assert.ok(driveVideoRoute.includes("status: 410"), "video upload endpoints must return 410 Gone");
  assert.ok(driveVideoRoute.includes("recording_discontinued"), "video upload endpoints must return recording_discontinued");
  assert.ok(!driveVideoRoute.includes("writeBinaryFile"), "video route must not upload new recordings to Drive");

  // 2. Screenshot capture still works across Quick Plan and extension
  assert.ok(planFlow.includes("<ImageUploader"), "Quick Plan Step 5 must preserve ImageUploader");
  assert.ok(planFlow.includes("Capture TradingView chart"), "Quick Plan Step 5 must preserve TradingView chart capture button");
  assert.ok(planFlow.includes("subscribeEmbedScreenshots"), "Quick Plan must preserve embed screenshot subscription");
  assert.ok(planFlow.includes("flushOfflineImages"), "Quick Plan must preserve offline image flushing");
  assert.ok(embedBridge.includes("edgebook:captured-screenshot"), "embed-bridge must preserve captured-screenshot handling");
  for (const dir of extDirs) {
    const overlay = read(`${dir}/tradingview-overlay.js`);
    assert.ok(overlay.includes("EDGEBOOK_CAPTURE_REQUEST"), `${dir}/tradingview-overlay.js must preserve camera capture`);
    assert.ok(overlay.includes("capture-clean-chart"), `${dir}/tradingview-overlay.js must preserve capture-clean-chart shortcut`);
    assert.ok(overlay.includes("edgebook:captured-screenshot"), `${dir}/tradingview-overlay.js must preserve screenshot forwarding`);
  }

  // 3. Existing video references remain intact (no schema/data removal)
  const types = read("src/lib/types.ts");
  assert.ok(types.includes("export interface EntryVideo"), "EntryVideo type must remain intact");
  assert.ok(types.includes("videos?: EntryVideo[];"), "JournalEntry.videos field must remain intact");
  assert.ok(planFlow.includes("videos: live?.videos ?? []"), "saveTrade must preserve existing entry.videos references");
  assert.ok(storage.includes("getVideo("), "storage must preserve getVideo for existing recordings");
  assert.ok(storage.includes("deleteVideo("), "storage must preserve deleteVideo for legacy cleanup");

  // 4. Existing videos can still be explicitly played on demand with preload="none" and no autoPlay
  assert.ok(driveVideoRoute.includes("export async function GET("), "GET /api/drive/video/[videoId] must remain available");
  assert.ok(driveVideoRoute.includes("export async function DELETE("), "DELETE /api/drive/video/[videoId] must remain available");
  assert.ok(friendVideoRoute.includes("export async function GET("), "GET /api/friends/media/video/[videoId] must remain available");

  assert.ok(entryDetail.includes("Play recording"), "EntryDetailModal must offer explicit Play recording trigger for existing videos");
  assert.ok(entryDetail.includes('preload="none"'), "EntryDetailModal video element must use preload='none'");
  assert.ok(!entryDetail.includes("autoPlay"), "EntryDetailModal must not autoPlay videos");

  assert.ok(lightbox.includes('preload="none"'), "Lightbox video element must use preload='none'");
  assert.ok(!lightbox.includes("autoPlay"), "Lightbox must not autoPlay videos");

  assert.ok(friendView.includes("Play recording"), "FriendJournalView must gate existing friend videos behind Play recording click");
  assert.ok(friendView.includes('preload="none"'), "FriendJournalView video element must use preload='none'");
  assert.ok(!friendView.includes("autoPlay"), "FriendJournalView must not autoPlay videos");

  // 5. Screenshot-only trades do not initiate video requests
  assert.ok(!entryDetail.includes("useVideoUrls"), "EntryDetailModal must not eagerly prefetch videos via useVideoUrls");
  assert.ok(!planFlow.includes("useVideoUrls"), "PlanTradeFlow must not call useVideoUrls");
  assert.ok(!planFlow.includes("flushOfflineVideos"), "PlanTradeFlow must not flush offline videos");
  assert.ok(!storage.includes("void flushOfflineVideos()"), "GoogleDriveDataStore.saveJournal must not flush offline videos");

  console.log("remove-screen-recording tests passed");
}

run();
