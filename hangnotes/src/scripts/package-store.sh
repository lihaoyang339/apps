#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
info="Resources/Info.plist"
plutil -lint "$info" Resources/Store.entitlements Resources/PrivacyInfo.xcprivacy
version="$(plutil -extract CFBundleShortVersionString raw "$info")"
bundle="$(plutil -extract CFBundleIdentifier raw "$info")"
ent="$stage/Store.entitlements"
cp Resources/Store.entitlements "$ent"
case "$*" in
    "") target="StoreQA"; identity="-" ;;
    --distribution)
        target="AppStore"
        identity="${APP_SIGN_IDENTITY:?Set APP_SIGN_IDENTITY to your Apple distribution identity}"
        installer="${INSTALLER_SIGN_IDENTITY:?Set INSTALLER_SIGN_IDENTITY to your Mac Installer Distribution identity}"
        profile="${PROVISIONING_PROFILE:?Specify the path to the Mac App Store provisioning profile}"
        [[ "$identity" != - && "$installer" != - ]] || exit 1
        security cms -D -i "$profile" > "$stage/profile.plist"
        python3 - "$stage/profile.plist" "$bundle" "$ent" <<'PY'
import datetime, plistlib, sys
source, bundle, target = sys.argv[1:]
with open(source, 'rb') as f:
    profile = plistlib.load(f)
if profile['ExpirationDate'] <= datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None):
    sys.exit("Provisioning profile has expired.")
if profile.get("ProvisionedDevices") or profile.get("ProvisionsAllDevices"):
    sys.exit("Use a Mac App Store distribution profile.")
allowed = profile['Entitlements']
team = profile['TeamIdentifier'][0]
prefix = profile['ApplicationIdentifierPrefix'][0]
app_id = prefix + '.' + bundle
if allowed.get('com.apple.application-identifier') != app_id or allowed.get('com.apple.developer.team-identifier') != team or allowed.get('com.apple.security.get-task-allow'):
    sys.exit("This distribution profile does not authorize " + bundle)
with open(target, 'rb') as f:
    ent = plistlib.load(f)
ent['com.apple.application-identifier'] = app_id
ent['com.apple.developer.team-identifier'] = team
with open(target, 'wb') as f:
    plistlib.dump(ent, f)
PY
        ;;
    *) echo "Usage: bash scripts/package-store.sh [--distribution]" >&2; exit 2 ;;
esac

bash scripts/build-app.sh
app="$stage/HangNotes.app"
ditto .build/HangNotes.app "$app"
if [[ "$target" == "StoreQA" ]]; then
    plutil -replace CFBundleIdentifier -string com.jack.hangnotes.storeqa "$app/Contents/Info.plist"
    plutil -insert HangNotesIsolated -bool true "$app/Contents/Info.plist"
else
    cp "$profile" "$app/Contents/embedded.provisionprofile"
    if [[ "${PRIVACY_POLICY_URL:-}" == https://?* ]]; then
        plutil -replace HangNotesPrivacyURL -string "$PRIVACY_POLICY_URL" "$app/Contents/Info.plist"
    else
        echo "Set PRIVACY_POLICY_URL to include the public privacy policy link before submission." >&2
    fi
fi
for asset in AppIcon.icns LineMark.svg PrivacyInfo.xcprivacy; do
    test -s "$app/Contents/Resources/$asset"
done
codesign --force --sign "$identity" --options runtime --entitlements "$ent" "$app"
codesign --verify --deep --strict "$app"
codesign -d --xml --entitlements - "$app" > "$stage/signed.plist"
test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.security.app-sandbox' "$stage/signed.plist")" = true

if [[ "$target" == "StoreQA" ]]; then
    mkdir -p .build/StoreQA
    rm -rf .build/StoreQA/HangNotes.app
    ditto "$app" .build/StoreQA/HangNotes.app
    codesign --verify --strict .build/StoreQA/HangNotes.app
    echo "Sandbox QA build only (ad hoc): .build/StoreQA/HangNotes.app"
else
    codesign -dvv "$app" 2>&1 | grep -Eq '^Authority=(Apple Distribution|3rd Party Mac Developer Application):'
    pkg="HangNotes-$version-MacAppStore.pkg"
    productbuild --component "$app" /Applications --sign "$installer" "$stage/$pkg"
    pkgutil --check-signature "$stage/$pkg" | tee "$stage/certificate"
    grep -Eq '(Mac Installer Distribution|3rd Party Mac Developer Installer):' "$stage/certificate"
    mkdir -p dist
    mv "$stage/$pkg" "dist/$pkg"
    echo "Ready for validation: dist/$pkg"
fi
