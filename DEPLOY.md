# Deploying CivicLedger Voter SaaS (Vercel + Firebase)

## 1. Deploy Firestore Rules & Indexes
From this project directory:

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore
```

`.firebaserc` already targets `civicledger-voter-saas`, and `firebase.json` deploys both `firestore.rules` and `firestore.indexes.json`.

## 2. Add Your Production Domain to Firebase Authorized Domains
In **Firebase Console → Authentication → Settings → Authorized domains**, add your Vercel domain (e.g. `your-project.vercel.app` and any custom domain).

## 3. Push Repository to GitHub
```bash
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

*(Never commit `.env.local` — `.gitignore` already excludes all `.env*` files except `.env.example`.)*

## 4. Import & Deploy on Vercel
1. Open [Vercel Dashboard](https://vercel.com/new) and import your GitHub repository (Framework Preset: **Next.js**).
2. Add all variables from `.env.example` into **Project Settings → Environment Variables** using the values from your local `.env.local`:
   - `NEXT_PUBLIC_APP_NAME`
   - `NEXT_PUBLIC_APP_URL` *(set to your live `https://...vercel.app` URL)*
   - `NEXT_PUBLIC_DEFAULT_LOCALE` (`en`)
   - `NEXT_PUBLIC_DATA_PROVIDER` (`firebase`)
   - `AUTH_SESSION_SECRET`
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
   - `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `FIREBASE_ADMIN_PROJECT_ID`
   - `FIREBASE_ADMIN_CLIENT_EMAIL`
   - `FIREBASE_ADMIN_PRIVATE_KEY` *(keep `\n` line breaks intact in Vercel)*
   - `GEMINI_API_KEY`
3. Click **Deploy**. Verify `/api/health` returns `{"status":"ok","mode":"firebase"}` once live.

### Optional CLI One-Shot Deploy (without GitHub)
```bash
npx vercel login
npx vercel --prod
```
