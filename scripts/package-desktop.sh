#!/bin/sh
# Package desktop Electron app. expo tooling needs main=expo-router/entry, so we
# switch main to electron/main.js only for the packager run, then restore.
# Usage: scripts/package-desktop.sh win32|linux [version]
set -e
PLATFORM="${1:-win32}"
# Stamp the packaged version into the web bundle: Constants.expoConfig is null
# in exported builds, so the update notice reads EXPO_PUBLIC_APP_VERSION.
export EXPO_PUBLIC_APP_VERSION="$(node -p "require('./package.json').version")"
node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));p.main='electron/main.js';fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n')"
trap "git checkout package.json 2>/dev/null || true" EXIT
npx @electron/packager . "Coptic Khmi" --platform="$PLATFORM" --arch=x64 --out=release --electron-version=45.5.0 --ignore='^/node_modules' --ignore='^/release' --ignore='^/\.git' --ignore='^/\.expo'
echo "Packaged. package.json main restored."
