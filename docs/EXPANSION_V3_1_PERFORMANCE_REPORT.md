# SIGNAL Expansion V3.1 — Performance Report

## Before vs. After Production Build (`npm run build`)

| Asset | Before (V3) | After (V3.1) | Change |
| --- | --- | --- | --- |
| Main entry (`index-*.js`) | 3,436.83 kB (gzip: 631.99 kB) | **221.91 kB** (gzip: 70.48 kB) | **-93.5%** |
| `ExpansionDashboardPage-*.js` | Bundled in main | **47.62 kB** (gzip: 14.12 kB) | Lazy route chunk |
| `uzslExpandedLexicon-*.js` | Bundled in main | **41.10 kB** (gzip: 12.40 kB) | Shared lazy data chunk |
| `UzSLDataCollectionPage-*.js` | Bundled in main | **21.97 kB** (gzip: 7.74 kB) | Lazy route chunk |
| `TalkPage-*.js` | Bundled in main | **680.17 kB** (gzip: 158.13 kB) | Lazy route chunk |
| `handTracking-*.js` | Bundled in main | **2,516.71 kB** (gzip: 377.45 kB) | Lazy chunk (camera routes only) |
| `uzbek-dictionary-*.js` | 4,823.57 kB (gzip: 391.02 kB) | **4,823.57 kB** (gzip: 391.02 kB) | Preserved lazy archive |

## Loading Changes
- `src/App.tsx` now uses `React.lazy` and `<Suspense>` for all sub-routes (`/talk`, `/dictionary`, `/expansion`, `/collection-tasks`, `/uzsl-data`, `/learn`, etc.), keeping `/` (`LandingPage`) fast and lightweight on 4 GB RAM machines.
- `uzbek-dictionary.json` (31,988 raw words) continues to load only when explicitly requested by the user on `/dictionary`.

## Remaining Bottlenecks & Deferred Work
- `handTracking-*.js` (2,516.71 kB) and `onnxruntime-web` WASM (29.5 MB) remain large when visiting camera/inference routes; these are inherent to client-side MediaPipe/TF.js/ONNX runtime dependencies and were intentionally left intact to preserve recognition behavior.
