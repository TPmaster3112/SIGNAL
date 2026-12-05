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

## Build

```sh
npm install
npm run build
npm test
npm run dev
```

Verification:

- `npm run build` passes with TypeScript and Vite.
- `npm test` passes eleven tests covering gesture recognition, ambiguous vocabularies, consistency checks, and backup payload validation.
- Full browser camera/microphone flows were not verified in this environment; the browser automation session could not load the local preview and local HTTP checks were blocked by the sandbox.

## Readiness assessment

This is a polished prototype, not a production-ready or universally competitive sign-language translation service. Recognition uses personal, one-hand landmark templates and needs user-recorded samples. A production launch still needs real-device/browser QA, testing with Deaf and hard-of-hearing users, measured recognition accuracy across people and conditions, stronger data import validation, deployment/security review, and a maintained sign-language dataset/model with appropriate community and licensing review.

The practice queue teaches recall of a user's own labels only. It does not contain community-reviewed teaching material for the ten listed sign languages.
