# Edgebook Quick Plan 2.0 — Safari · Brave · Chrome · Edge

A floating **Plan Trade** window over **TradingView**: instant to open, themeable, and synced across tabs.

**Source of truth:** edit files in `extension/` only. `install.sh` copies them into the Xcode project before building.

---

## Install in Safari (macOS)

1. `./install.sh` (builds, installs to /Applications, opens the app)
2. Safari → Settings → Advanced → *Show features for web developers*
3. Develop → *Allow Unsigned Extensions* (needed for local ad-hoc builds; re-enable after each Safari restart)
4. Safari → Settings → Extensions → enable **Edgebook Quick Plan** → *Always Allow on Every Website* (or allow `tradingview.com` and `edgebook-journal.vercel.app`)

## Install in Brave (also Chrome / Edge)

1. Open `brave://extensions`, switch on **Developer mode** (top right)
2. **Load unpacked** → choose the `extension/` folder
3. Click the puzzle icon and **pin** Quick Plan
4. Shortcuts: `brave://extensions/shortcuts` (Option+Shift+P / Option+Shift+E are suggested; if another extension owns them, set your own there)
5. After editing any file: press the reload arrow on the extension card. Open TradingView tabs are re-injected automatically.

Brave Shields: if the window shows "Can't reach Edgebook", click the lion icon on TradingView and lower Shields for that site, or allow `edgebook-journal.vercel.app`.

---

## Shortcuts

| Action | Shortcut |
|---|---|
| Show / hide Quick Plan | **⌥ ⇧ P** (Alt+Shift+P) |
| Capture clean chart and attach | **⌥ ⇧ E** (Alt+Shift+E) |
| Record trade screen and tag to trade | **⌥ ⇧ R** (Alt+Shift+R) |
| Paste a screenshot into attachments | **⌘ V** |
| Close settings | **Esc** |

## Customize (slider icon in the title bar)

Theme (Auto / Light / Dark) · accent colour (7 presets + any custom colour) · window opacity · fade when idle · corner radius · size presets (Compact / Standard / Large, or drag any edge) · macOS or Minimal controls · snap to corners · **Instant open** (pre-loads in the background) · reopen where you left off · auto-open on charts · reduce motion · live shortcut list · sync status and **Sync now**.

Settings sync instantly to every open TradingView tab.

## Permissions

- `tradingview.com`: show the window and capture the chart
- `edgebook-journal.vercel.app`: sync theme and session
- `storage`: remember settings and position; `alarms`: keep the session fresh; `scripting`: attach to tabs that were open before install/update; `tabs`/`activeTab`: chart capture and toggling
