#!/bin/zsh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT="$ROOT_DIR/macos-app/Edgebook Quick Plan/Edgebook Quick Plan.xcodeproj"
BUILD_DIR="$ROOT_DIR/build"
DIST_APP="$ROOT_DIR/dist/Edgebook Quick Plan.app"
EXT_SRC="$ROOT_DIR/extension"
EXT_DST="$ROOT_DIR/macos-app/Edgebook Quick Plan/Edgebook Quick Plan Extension/Resources"

# 1. Validate manifest.json & production origin guard
PROD_ORIGIN="https://edgebook-journal.vercel.app"
if command -v python3 >/dev/null 2>&1; then
  python3 - "$EXT_SRC/manifest.json" <<'PY'
import json, sys
p = sys.argv[1]
with open(p, "r", encoding="utf-8") as f:
    m = json.load(f)
assert m.get("manifest_version") == 3, "manifest_version must be 3"
assert m.get("background", {}).get("service_worker") == "background.js", "missing background.js"
for cs in m.get("content_scripts", []):
    assert not cs.get("css"), f"zero-UI violation: CSS injected in {cs}"
print("Manifest V3 check passed:", m.get("name"), m.get("version"))
PY
fi

for f in "$EXT_SRC/manifest.json" "$EXT_SRC/core/journal-writer.js" "$EXT_SRC/dashboard.html"; do
  if ! grep -q "$PROD_ORIGIN" "$f" || grep -q "localhost:3000" "$f"; then
    echo "ERROR: $f is not configured for production origin ($PROD_ORIGIN). Aborting Safari install." >&2
    exit 1
  fi
done

# 2. Single source of truth: ./extension  ->  Xcode extension Resources (what Safari actually loads).
echo "Syncing extension sources into the Xcode project..."
mkdir -p "$EXT_DST"
rsync -a --delete --exclude='.DS_Store' "$EXT_SRC/" "$EXT_DST/"

# 3. Check for full Xcode installation (not just Command Line Tools)
if [[ -z "${DEVELOPER_DIR:-}" ]]; then
  ACTIVE_DEV_DIR="$(xcode-select -p 2>/dev/null || true)"
  if [[ "$ACTIVE_DEV_DIR" == *"CommandLineTools"* || -z "$ACTIVE_DEV_DIR" ]]; then
    if [[ -d "/Applications/Xcode.app/Contents/Developer" ]]; then
      export DEVELOPER_DIR="/Applications/Xcode.app/Contents/Developer"
      echo "Detected Xcode at /Applications/Xcode.app — using DEVELOPER_DIR=$DEVELOPER_DIR"
    else
      echo "ERROR: Full Xcode is required to build the Safari Web Extension, but /Applications/Xcode.app was not found." >&2
      echo "Active developer dir: ${ACTIVE_DEV_DIR:-none}" >&2
      echo "Install Xcode from the Mac App Store, then run:" >&2
      echo "  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer" >&2
      echo "  zsh safari-extension/install.sh" >&2
      echo "" >&2
      echo "Alternative (no Xcode needed): Load $EXT_SRC unpacked in Google Chrome via chrome://extensions." >&2
      exit 1
    fi
  fi
fi

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "ERROR: xcodebuild is not runnable in this environment." >&2
  echo "If you are running from a sandboxed shell, run this directly in macOS Terminal:" >&2
  echo "  cd \"$ROOT_DIR/..\" && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer zsh safari-extension/install.sh" >&2
  exit 1
fi

echo "Building Edgebook Quick Plan for macOS Safari..."
xcodebuild \
  -project "$PROJECT" \
  -scheme "Edgebook Quick Plan" \
  -configuration Release \
  -derivedDataPath "$BUILD_DIR" \
  CODE_SIGN_IDENTITY="-" \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGNING_ALLOWED=YES \
  AD_HOC_CODE_SIGNING_ALLOWED=YES \
  clean build

BUILT_APP="$BUILD_DIR/Build/Products/Release/Edgebook Quick Plan.app"
BUILT_STANDALONE_APPEX="$BUILD_DIR/Build/Products/Release/Edgebook Quick Plan Extension.appex"

verify_bundle() {
  local app_path="$1"
  local app_plist="$app_path/Contents/Info.plist"
  local ext_dir="$app_path/Contents/PlugIns/Edgebook Quick Plan Extension.appex"
  local ext_plist="$ext_dir/Contents/Info.plist"
  local ext_res="$ext_dir/Contents/Resources"

  local app_id ext_id app_ver app_build ext_ver ext_build
  app_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app_plist")"
  ext_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$ext_plist")"
  app_ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app_plist")"
  app_build="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app_plist")"
  ext_ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$ext_plist")"
  ext_build="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$ext_plist")"

  [[ "$app_id" == "app.edgebook.quickplan" ]] || { echo "ERROR: Unexpected app bundle ID: $app_id" >&2; exit 1; }
  [[ "$ext_id" == "app.edgebook.quickplan.Extension" ]] || { echo "ERROR: Unexpected extension bundle ID: $ext_id" >&2; exit 1; }
  [[ "$app_ver" == "$ext_ver" && "$app_build" == "$ext_build" ]] || { echo "ERROR: Version mismatch app($app_ver/$app_build) vs ext($ext_ver/$ext_build)" >&2; exit 1; }

  for f in "$ext_res/manifest.json" "$ext_res/core/journal-writer.js" "$ext_res/dashboard.html"; do
    if ! grep -q "$PROD_ORIGIN" "$f" || grep -q "localhost:3000" "$f"; then
      echo "ERROR: Built resource $f failed production origin check ($PROD_ORIGIN)." >&2
      exit 1
    fi
  done
  echo "Verified bundle: $app_path (app=$app_id, ext=$ext_id, version=$app_ver ($app_build), origin=$PROD_ORIGIN)"
}

echo "Verifying newly built bundle before installation..."
verify_bundle "$BUILT_APP"

mkdir -p "$ROOT_DIR/dist"
rm -rf "$DIST_APP"
cp -R "$BUILT_APP" "$DIST_APP"

echo ""
echo "Built: $DIST_APP"
echo "Installing to /Applications/Edgebook Quick Plan.app..."
rm -rf "/Applications/Edgebook Quick Plan.app"
cp -R "$DIST_APP" "/Applications/Edgebook Quick Plan.app"

# Remove duplicate pluginkit registrations from build/ and dist/ so Safari only shows 1 extension
pluginkit -r "$BUILT_APP/Contents/PlugIns/Edgebook Quick Plan Extension.appex" >/dev/null 2>&1 || true
pluginkit -r "$BUILT_STANDALONE_APPEX" >/dev/null 2>&1 || true
pluginkit -r "$DIST_APP/Contents/PlugIns/Edgebook Quick Plan Extension.appex" >/dev/null 2>&1 || true
rm -rf "$BUILT_APP" "$BUILT_STANDALONE_APPEX" "$DIST_APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "/Applications/Edgebook Quick Plan.app" >/dev/null 2>&1 || true
pluginkit -a "/Applications/Edgebook Quick Plan.app/Contents/PlugIns/Edgebook Quick Plan Extension.appex" >/dev/null 2>&1 || true

echo "Verifying installed bundle in /Applications..."
verify_bundle "/Applications/Edgebook Quick Plan.app"
pluginkit -m -v -i app.edgebook.quickplan.Extension

echo ""
echo "Installed cleanly. Opening Edgebook Quick Plan..."
echo "Next manual steps in Safari:"
echo "  1. Safari -> Settings -> Developer -> Allow Unsigned Extensions (enter macOS password)."
echo "  2. Safari -> Settings -> Extensions -> enable Edgebook Quick Plan and allow on tradingview.com & vestmarkets.com."
open "/Applications/Edgebook Quick Plan.app" || true
