# What works a little differently on the web

Everything in the app is in the web version: Home, Movies, Ideas, Library, Settings, the movie workspace with all 9 tabs, the story editor, the screenplay writer and reader, scenes, characters with life stages, looks and personalities, dialogues, world building, production, search, voice notes, themes, backups, exports, trash and Drive sync.

A browser can't do a few things a phone app can. Here is what changes.

1. **Voice typing needs Chrome, Edge or Safari, and internet.** The browser sends the sound to Google (in Chrome) or Apple (in Safari) to turn it into text, the same way the phone does. Firefox has no voice typing. If the browser can't do it, the app says so and you can use the microphone key on your keyboard.

2. **The app icon doesn't change with the colour theme.** On the phone, choosing Gold or Ruby also changes the home screen icon. A browser can't change an installed icon, so it stays green. The small icon on the browser tab does follow your colour.

3. **Your stories live inside the browser.** They are kept in that browser on that device. If you clear the browser's site data, they are deleted. Keep Drive sync on, or use "Save file" in Backup & restore now and then. Stories in Chrome are not seen by Safari on the same phone.

4. **Automatic backup to a folder works only in Chrome or Edge on a computer.** Phones and Safari can't let a website write to a folder by itself. Everywhere else, use "Save file" in Backup & restore now and then.

5. **Google Drive sign-in lasts about an hour at a time.** After that the app quietly asks Google again. If Google wants you to confirm, the Home screen shows "Sign in again", like in the app. Before sync can work at all, the web version needs its own client ID (see GOOGLE_DRIVE_SYNC_WEB.md). Until then it works fully offline.

6. **PDF text can't be selected.** The PDFs look the same as the app's, with the watermark, but each page is a picture. This keeps Telugu and other scripts looking right in every browser.

7. **"Keep screen on" and full screen depend on the browser.** Chrome, Edge and new Safari support them. If a browser doesn't, the switch simply has no effect.

8. **Sharing a file.** On phones, "Share" opens the normal share sheet. On most computers there is no share sheet, so use "Save to device" instead.
