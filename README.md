# Coptic Khmi - Desktop

Windows desktop version of the Coptic dictionary mobile app (`coptic-dictionary-mobile`).
It runs the same React Native screens and data (dictionary, Bible, Learn Coptic, training, etc.) through
`react-native-web` inside an Electron window. The mobile repo is not modified; this is a separate copy.

## Run (development)

```
npm install --legacy-peer-deps
npm run build:web      # exports the app to dist/
npm start              # opens the Electron window
```

Needs Node 20+.

## Build a Windows app

```
npm run dist:win       # installer + portable .exe in release/ (run on Windows)
```

Or without installing: `npx @electron/packager . "Coptic Khmi" --platform=win32 --arch=x64 --out=release --overwrite`
after `npm run build:web`.

## What differs from mobile

- The Bible JSON files are in `public/bible/` and load on demand (instead of being bundled in one script).
- The mobile-only "new version" popup and push-notification popup are turned off.
- Native-only features (push notifications, haptics, background fetch, media library) do nothing on desktop.
- Audio and Drive/GitHub links use the same URLs as the mobile app and need an internet connection.
- `app/` , `components/`, `hooks/` are copied from mobile and may drift. Re-copy files when the mobile app changes.

## Status

First version. Verified: app starts in Electron, dictionary search works. Other screens (Bible, Learn Coptic,
training, handwriting, share/export) have not all been tested on desktop.
