# SIGNAL Expansion V3.1 — Testing Report

## Automated Checks
- **Node test suite (`npm test`)**: **56 / 56 passed** (0 failed, 0 skipped), including V1 vocabulary/search/normalization, V2 prioritization/quality/readiness/manifests, V3 semantic graph/clustering/gesture records/collection tasks/architecture spec, and V3.1 integration, safe JSON import, CSV formula-injection, and route-splitting checks.
- **TypeScript (`npx tsc --noEmit`)**: Passed (0 errors).
- **Vite production build (`npm run build`)**: Passed.
- **Python backend tests (`uzsl-service/tests`)**: 7 / 7 passed.
- **Python training/validation tests (`uzsl-service/training`)**: 11 / 11 passed.
- **Production baseline verifier (`uzsl-service/training/verify_production_baseline.py`)**: Passed (`50` classes `0..49`, checkpoint SHA-256 `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065`, expansion candidates excluded from inference, runtime routing disabled).

## Browser / UI Testing Limitations
- No live headless browser or webcam session was launched in this environment; UI/route integration was verified via TypeScript compilation, Vite production bundling, and source-level integration tests.
- All linguistic/sign-level approvals remain unverified until reviewed by Deaf UzSL signers and linguists.
