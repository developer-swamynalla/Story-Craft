# Story Craft (web version, Angular)

This is Story Craft 2.4.0 rebuilt as a web app with Angular. It has the same screens, the same features and the same look as the phone and tablet app. It runs in a browser on a phone, tablet or computer, and it can be installed to the home screen like an app.

Your stories stay on the device, inside the browser's own storage. Nothing goes to a server, except Google Drive sync if you turn it on.

## What's in this folder

- `web-app/` is the finished app, ready to put on any website host (for example Netlify, Firebase Hosting or GitHub Pages). Upload the whole folder as it is.
- `src/` is the source code.
- `WEB_DIFFERENCES.md` explains, in plain words, what works a little differently in a browser.
- `GOOGLE_DRIVE_SYNC_WEB.md` explains how to turn on Drive sync for the web version.

## Try it on a computer

You need Node.js 22 or newer.

```
npm install
npm start
```

Then open http://localhost:4200 in Chrome.

## Build the web app again after a change

```
npm install
npx ng build
```

The new app is in `dist/story-craft/browser/`. Copy everything in it to your website host.

The app must be served over https (or from localhost), because install, offline use, voice and the microphone need it.

## Install it like an app

- Android (Chrome): open the site, tap the ⋮ menu, then "Install app" or "Add to Home screen".
- iPhone or iPad (Safari): open the site, tap Share, then "Add to Home Screen".
- Computer (Chrome or Edge): click the install icon at the right end of the address bar.

After the first visit it also works with no internet.

## Moving stories between the app and the web version

The backup file is the same format. In the phone app, go to Settings > Backup & restore and save a backup. In the web version, go to Settings > Backup & restore, tap Restore, and pick that file. It works the other way too. Universes (added in 2.5.7) travel in backups and Drive sync; older versions of the app simply ignore them.

## Where things are in the code

- `src/app/screens/` holds one file per screen (home, movies, ideas, library, settings, workspace tabs, story, screenplay, scene, character, search, voice notes, universes). `src/app/domain/formats.ts` describes each film format: its extra fields and its story structure.
- `src/app/data/` holds the database (IndexedDB through Dexie, same tables as the app), settings, backup and search.
- `src/app/sync/` holds Google Drive sync (same file and merge rules as the app, so phone, tablet and web can share one Drive).
- `src/app/export/` makes PDF and text exports.
- `src/app/voice/` holds voice typing.
- `src/app/ui/` holds shared pieces: theme and palettes, buttons, fields, menus, the image viewer, navigation.

Built with Angular 22 (standalone components and signals), Dexie, jsPDF and JSZip.

## Android APK (the same app wrapped with Capacitor)

The Android app (2.5.14) is this Angular app packaged for Android as **Story Craft** (`com.storycraft`, versionCode 40). It is signed with the same release key as the native Story Craft app, so it installs as an update of it, and Google Drive sign-in uses the Android OAuth client already set up for that key.

On the phone, Google sign-in uses Android's own Google screen (android/app/src/main/java/com/storycraft/GoogleDrivePlugin.java), voice typing uses the phone's Google speech service, and Share and Save use Android's share sheet and the Documents/Story Craft folder.

To build it again (needs Node 22, JDK 21 and the Android SDK):

```
npm install
npx ng build
npx cap sync android
cd android
./gradlew assembleRelease
```

Signing reads `keystore.properties` (and the key it names) from the folder in the STORYCRAFT_KEYSTORE_DIR setting. The signing key is private and is not in this repository, so a fresh checkout can build debug APKs but not signed releases. Bump versionCode in android/app/build.gradle for every update.
