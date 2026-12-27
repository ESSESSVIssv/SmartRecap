# SmartRecap

Your meetings. Your decisions. Your memory.

SmartRecap is a text-first AI meeting memory platform built with React, TypeScript, Vite, Tailwind CSS, Firebase Authentication & Firestore (plus optional browser-local storage), and server-side Gemini AI (`gemini-helium`).

## Storing Your Code & Deploying to Vercel

1. **Push to GitHub**
   - In AI Studio, open the **GitHub** panel to sync/push this repository to your GitHub account.

2. **Import into Vercel**
   - Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
   - Vercel automatically detects `vercel.json` (Vite build to `dist/` + serverless functions in `api/`).

3. **Set Environment Variables in Vercel**
   - Under **Project Settings → Environment Variables**, add:
     - `GEMINI_API_KEY` — your Gemini API key (server-only, never exposed to browsers).
   - Firebase config already loads from `firebase-applet-config.json`, or you can override it with `FIREBASE_PROJECT_ID` and the `VITE_FIREBASE_*` keys listed in `.env.example`.

4. **Authorize Your Domains in Firebase (Required for Google Sign-In)**
   - Open [Firebase Console](https://console.firebase.google.com/) → project `cellular-computer-hcf5x` → **Authentication → Settings → Authorized domains**.
   - Click **Add domain** and add:
     - Your deployed Vercel domain (e.g. `your-app.vercel.app`)
     - Any AI Studio preview domains if you see `auth/unauthorized-domain`.

5. **Optional: Enable Email/Password Sign-In**
   - In Firebase Console → **Authentication → Sign-in method**, enable **Email/Password** if you want users to register with email + password in addition to Google Sign-In.

## Local Development

```bash
npm install
npm run dev
```

Runs the Express + Vite server on `http://localhost:3000`.
