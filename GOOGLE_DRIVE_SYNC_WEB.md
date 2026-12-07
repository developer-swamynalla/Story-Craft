# Turn on Google Drive sync for the web version

The web version uses the same Drive file as the phone and tablet app, so all your devices stay in step. Google needs one extra "Web application" client in the same Google Cloud project you already set up (story-craft-516911). It takes about five minutes.

You need the website address where Story Craft is hosted first (for example `https://storycraft.netlify.app`).

1. Open https://console.cloud.google.com and pick the project **story-craft-516911**.
2. Go to **APIs & Services > Credentials**.
3. Tap **Create credentials > OAuth client ID**.
4. Application type: **Web application**. Name: `Story Craft web`.
5. Under **Authorised JavaScript origins**, add your website address (no slash at the end). For testing on a computer, also add `http://localhost:4200`.
6. Tap **Create**, then copy the **Client ID** (it ends in `.apps.googleusercontent.com`).
7. Open `src/app/config.ts` and paste it between the quotes:

   ```
   export const GOOGLE_WEB_CLIENT_ID = 'paste-it-here.apps.googleusercontent.com';
   ```

8. Build again (`npx ng build`) and upload the new `dist/story-craft/browser/` folder.

Your Gmail is already a test user in that project, so sign-in will work straight away. In Story Craft, go to **Settings > Backup & restore > Sync your devices** and sign in with the same Gmail you use on the phone.

Nothing else changes: the Drive API is already on, and the app only asks for its own hidden app folder in your Drive, as on the phone.
