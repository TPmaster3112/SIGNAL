# SIGNAL

SIGNAL is a local-first communication prototype for language-tagged personal gesture vocabularies, text, and browser speech tools. It does not claim to translate full sign languages.

It includes an opt-in spaced review queue for the user's own trained gestures. This is personal vocabulary practice, not a language course. See [product research and decisions](./PRODUCT_RESEARCH.md) for competitor patterns, documented pivots/discontinuations, and production requirements.

## Run locally

Requires Node.js 18 or newer.

### Windows

Double-click `START_SIGNAL.bat`. It checks Node.js, installs project dependencies if needed, and opens SIGNAL in your browser. Keep the terminal window open while using the app. Do not open `index.html` directly; this React project needs the Vite development server.

### macOS / Linux

```sh
npm install
npm run dev
```

To create a production build:

```sh
npm run build
npm test
npm run preview
```

Camera access requires HTTPS in production or `localhost` during development. The sign-language directory offers resources for ten languages and links to third-party dictionaries. You can tag your own recorded signs with a language and filter Talk recognition by it. The external sites, dictionaries, and their media are not copied into SIGNAL; this feature is not an automatic sign-language translator.

## UzSL recognition and data

The UzSL option uses the existing 50-class, 32-frame model. Its **Alohida ishoralar** mode is an isolated-sign fallback and rearms after both hands disappear. **Ketma-ket · chegarani men belgilayman** keeps hands-free transitions possible by asking the signer/operator to confirm each stable model candidate; it is manual boundary annotation, not automatic continuous-language segmentation.

The **UzSL ma’lumot yig‘ish** page records landmarks only after explicit consent and a deliberate start action. It keeps recordings in tab memory until JSON export, allows deletion, and does not record or upload camera video. See [training pipeline](./uzsl-service/training/README.md), [architecture](./uzsl-service/ARCHITECTURE.md), and the [data source review](./uzsl-service/DATA_SOURCES.md).

For a physical-camera manual check and landmark collection steps, follow the [UzSL camera smoke test](./uzsl-service/CAMERA_SMOKE_TEST.md). Public release gates are listed in the [UzSL release checklist](./uzsl-service/RELEASE_CHECKLIST.md).

SIGNAL includes no training recordings or approved validation set. Do not claim an accuracy gain or replace the production checkpoint until a qualified UzSL reviewer has approved class labels and a participant-held-out dataset has been evaluated.

## Vercel’da ulashish

`vercel.json` React Router sahifalariga bevosita kirilganda 404 chiqmasligi uchun SPA rewrite qo‘shadi. Vercel’da **New Project → Import** orqali ushbu papka GitHub repozitoriyasini tanlang; Framework `Vite`, Build Command `npm run build`, Output Directory `dist` bo‘lsin. Deploy tugagach Vercel public `*.vercel.app` havola beradi. Yoki Vercel CLI o‘rnatilgan va hisobga kirilgan terminalda `vercel --prod` buyrug‘ini bajaring.

Imo kuzatuvi kamera ruxsati va HTTPS talab qiladi. Speech-to-text ayrim brauzerlarda provayder xizmatiga audio yuborishi mumkin; sayt ichidagi maxfiylik eslatmasini foydalanuvchilar ko‘rsin.

See [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) for current features, limitations, and verification status.
