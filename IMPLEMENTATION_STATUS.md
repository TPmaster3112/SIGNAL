# SIGNAL — implementation status

## Current product

SIGNAL is a privacy-first, local-first communication prototype. People can train a personal vocabulary of hand gestures, compose text, use browser speech features, and access quick phrase and emergency screens. It is not a general sign-language translator.

## Implemented in this delivery

- Reworked the landing page into an Uzbek-language, youth-oriented soft-tech visual system with editorial typography, pastel glass surfaces, a layered 3D-style hand illustration, and restrained motion.
- Updated the app header, navigation, footer, cards, buttons, and form controls to use the new visual system.
- Added a searchable catalog of ten sign languages with a resource link for every card, including CSL. The catalog lets users add a personal sign tagged to a selected language and carry that language into Talk recognition.
- Added language-scoped personal gesture recognition in Talk. Existing untagged recordings remain available under “All trained signs” and are classified as personal/unassigned when a language filter is selected.
- Matched the hand-landmark overlay to the actual `object-fit: cover` camera crop and device pixel ratio; added a persistent optional mirror preview control.
- Replaced TTS provider/voice names with readable language names and a language selector; the browser chooses the best available voice for that language.
- Added an explicit live-gesture recognition action, a clear prompt about the required user-trained samples, and one-click copying for the resulting text sentence.
- Added a not-found route so invalid/deep links show a usable recovery screen rather than a blank page.
- Set Uzbek page metadata and social sharing metadata.
- Added reduced-motion behavior for decorative animation.
- Repaired the hand-tracking loader to use MediaPipe's browser script and the already-open camera stream, avoiding a second camera capture.
- Repaired Talk-page frame updates, restored training samples from IndexedDB on reload, and normalized legacy numeric landmark samples.
- Allowed static handshapes as valid training samples, fixed camera-switch races and stale streams, and made the landmark canvas clear when tracking stops.
- Added usable voice-input controls, transcript insertion, changing speech state, and a notice that browser STT can send audio to the browser vendor.
- Fixed the My Signs camera lifecycle so its conditional video preview receives the active camera stream and starts hand tracking after a sign is selected.
- Serialized MediaPipe initialization so fast page changes cannot mistake an in-flight model load for a ready tracker.
- Remove failed MediaPipe script elements so a retry can fetch the model again after a temporary CDN/network failure.
- Reduced Dynamic Time Warping memory use, filtered malformed frames, and prevent an exact tie between two gesture classes from receiving high confidence.
- Kept gesture frame data in IndexedDB only, avoiding a duplicate large landmark payload in localStorage; made sample add/delete and sign deletion transactional.
- Added a built-in Node test suite for static signs, malformed frames, recognition, ambiguity rejection, unknown gestures, and sequence edge cases.
- Removed an unused third-party browser import map; the development server now binds locally by default and production builds omit publicly served source maps.
- Extracted backup validation into a pure service and added tests for current/legacy backup shape handling before database writes.
- Made Settings load its IndexedDB-backed signs before export and react to browser voice availability changes.
- Changed sign testing to evaluate a short recent sequence of tracked frames instead of a single still frame.
- Fixed sign testing to compare against the trained vocabulary; a one-class self-comparison can no longer report a misleading successful recognition.
- Added a leave-one-recording-out vocabulary consistency diagnostic with per-sign results; the UI explicitly states this does not measure new-signer or real-world accuracy.
- Fixed recognition and accessibility preferences so slider changes persist immediately and saved accessibility classes are restored on page load.
- Fixed quick phrase speech failures to show a useful message, corrected phrase text color classes, and made phrase actions keyboard-accessible without nesting buttons inside a button-like card.
- Added backup file size and shape checks and made sign/sample import transactional, so malformed backups do not partially overwrite the local database.
- Clarified that browser text-to-speech voices and speech recognition may use remote provider services, depending on the browser and selected voice.
- Added an opt-in spaced review flow for the user's own gesture vocabulary, with self-rating and a browser-local review schedule.
- Added a source-linked product research brief covering current learning products, documented pivots/discontinuations, lessons for SIGNAL, and launch gates.

## Technical scope and limitations

- Language tags scope only the user's own recorded gesture samples. The sign-language catalog is a resource directory, not a sign-to-sign-language translation model or a set of in-app lessons.
- Direct links leave SIGNAL and open third-party sites. Their media and datasets are not copied into this project; commercial redistribution would require separate source and licensing review.
- The current recognizer is template-based and uses the user's recorded examples. Multi-hand and facial grammar recognition are not implemented.
- Text-to-speech and speech-to-text depend on browser support and voice availability. Browser speech recognition may use browser or vendor services; check the browser's own privacy behavior.
- No paid API, cloud room, account, or secret key was added. Those require product decisions and credentials and would change the current local-first privacy model.

## UzSL continuous recognition and data readiness

- The existing 50-class checkpoint contract remains in place: 1,662 input landmark values, 32 temporal frames, 708 preprocessed channels, and 50 outputs.
- Talk has an isolated-sign fallback and a manual-boundary sequence mode. The latter allows hands to remain visible between confirmed words; it is human-segmented output, not automatic continuous sign-language translation.
- The browser maintains bounded landmark transmission and smoothing; the backend has one inference worker per WebSocket connection and coalesces frame updates while inference runs. Reconnect resets transient inference state and preserves the in-memory confirmed phrase.
- The separate data-collection page records consented, manually segmented landmarks only, keeps drafts in tab memory, supports sequence review/deletion, and validates before JSON export. The training pipeline validates exports, uses participant-grouped splits, reports per-class metrics/confusion matrix, and keeps experiments separate from runtime configuration.
- The project contains no approved continuous-sign dataset or participant-held-out validation data. Do not make accuracy claims, replace the checkpoint, add unsupported classes, or enable automatic segmentation until suitable reviewed data and evaluation exist.
- See [camera smoke test](./uzsl-service/CAMERA_SMOKE_TEST.md), [training instructions](./uzsl-service/training/README.md), [data source review](./uzsl-service/DATA_SOURCES.md), and [release checklist](./uzsl-service/RELEASE_CHECKLIST.md).

## Dataset integrity and class-manifest layer (Sprint 1)

- Added a versioned dataset integrity layer in TypeScript (`src/types/uzslDatasetIntegrity.ts`, `src/services/uzslDatasetIntegrity.ts`) and a matching Python implementation (`uzsl-service/training/dataset_integrity.py`). Both use the same canonical JSON and SHA-256 contract.
- Added a stable identity contract that distinguishes the dictionary concept ID (`uzsl:concept:<class>`), sign definition ID (`uzsl:signdef:v1:<class>`), deterministic dataset sample ID (`uzsl:sample:<16 hex>`), recognition class ID (`uzsl:recognition-class:<class>`), and model output index. Class identity validation preserves the exact 50 baseline class IDs and output order as an immutable prefix, while display glosses are not part of identity.
- Added fail-closed authorization validation: every training-eligible sample requires verified source provenance, an active verified explicit permission or verified applicable license permitting ML training, verified granted participant consent, a participant pseudonym, sign-definition/recognition-class references, and a valid 1662-value landmark payload. Missing, unverified, revoked, pending, or non-training permission/consent records are rejected.
- Added quality and duplicate validation: schema/version, finite timestamps and landmarks, contiguous human-marked segments, minimum sign length, usable hand-visible frames, and duplicate detection over canonical content hashes.
- Added deterministic participant-separated train/validation/test splitting. It fails closed when fewer than three participants exist, when ratios are invalid, or when participant groups would be empty; it never falls back to random sample splitting.
- Added canonical reproducible manifest generation and verification containing schema version, dataset identity/version, class manifest, authorized sample IDs, source/permission/consent references, split assignments, preprocessing configuration (`1662` raw values to `32 x 708`), content hashes, and `manifestSha256`.
- Integrated integrity verification with `uzslDatasetRegistry.ts`, `uzslTrainingPipeline.ts`, and `uzsl-service/training/validate_dataset.py`. The integrity manifest is optional for existing dry-run/offline registry and pipeline paths for backward compatibility, and is verified strictly when supplied.
- Synthetic fixtures used by tests are marked synthetic and are never treated as training eligible. No real dataset, license, consent record, annotation, or model result was fabricated.

Limitations:

- No authorized continuous-sign dataset or verified real participant-consent records exist yet, so no real training was run and the production checkpoint was not replaced or promoted.
- The integrity manifest is not automatically produced by the browser data-collection page; it must be built from a dataset plus explicit provenance, permission, consent, and reviewed identity class manifest inputs.

## Build

```sh
npm install
npm run build
npm test
npm run dev
```

Verification:

- `npx tsc --noEmit` passes; `npm run build` passes TypeScript and Vite (Vite reports the existing large-bundle warning and ignored `use client` directive).
- `npm test`: 87 tests pass, 0 failed, including 11 dataset integrity tests such as identity/schema validation, authorization fail-closed cases, malformed landmarks, duplicate detection, participant-leakage rejection, deterministic splitting, manifest tamper detection, registry/pipeline integration, and the cross-language TypeScript/Python canonical manifest SHA-256 agreement test.
- Training Python unittest suite: 34 tests pass, 0 failed, 0 skipped, including 9 dataset integrity tests and the cross-language manifest hash check.
- Backend Python unittest suite: 11 tests pass, 0 failed. The timing-sensitive WebSocket inference tests can fail when run under heavy concurrent CPU load; they pass when run without contention.
- Python `compileall` passes for backend and training modules.
- Physical camera behavior, browser permission UX, actual signer predictions, and production Render startup/load/latency have not been tested in this environment. Follow the manual camera smoke test before practical sign-recognition evaluation.

## Readiness assessment

This is a prototype ready for supervised practical testing, not a production-ready or universally competitive sign-language translation service. Personal gesture recognition uses user-recorded samples. UzSL uses an existing isolated-sign checkpoint plus manual word boundaries. A public continuous-recognition release still needs real-device/browser QA, testing with Deaf and hard-of-hearing users, measured recognition/segmentation quality across participants and conditions, hosting resource measurements, and appropriate community, data-rights, and licensing review.

The practice queue teaches recall of a user's own labels only. It does not contain community-reviewed teaching material for the ten listed sign languages.
