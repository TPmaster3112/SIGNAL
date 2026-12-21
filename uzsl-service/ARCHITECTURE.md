# UzSL recognition architecture

## Runtime path

1. Browser camera frames are consumed by MediaPipe Holistic. Camera pixels remain in the browser.
2. `handTrackingService` creates the approved raw vector: face 468×3, pose 33×4, right hand 21×3, left hand 21×3 = 1,662 values. Missing points are represented as zero as in the existing model input convention.
3. The frontend sends landmarks over `/ws/infer` at no more than 30 frames/s. The browser drops frames if its WebSocket send buffer exceeds 64 KiB.
4. Each connection owns one 32-frame deque and one inference worker. New frames update the deque while inference runs; an event coalesces queued inference requests. Sequence generation, hand visibility, and frame age prevent stale results from being emitted.
5. Backend preprocessing selects the established landmarks, centers and normalizes, then derives the existing temporal channels to produce `(32, 708)`. The 50-class, 192-dimension checkpoint interface is unchanged.
6. The frontend smooths model labels using 2 of the latest 3 predictions. History and model buffering are separate.

## Word boundary modes

- **Isolated** preserves the existing automatic one-entry-per-visible-hand-sequence behavior. Both hands absent for more than five received frames resets the backend sequence and rearms the UI.
- **Continuous, manual boundary** shows the smoothed candidate and adds it only when the user presses the boundary button. Hands can stay visible between words. A fresh candidate is required after each confirmation. This mode leaves lexical/temporal boundary decisions to the signer/operator; it is not automatic segmentation or grammatical translation.

The automatic continuous segmenter is intentionally not enabled. A rolling isolated classifier emits a class during transitions, so class changes or confidence alone do not prove sign boundaries. Motion onset/offset policies need consented, expert-reviewed continuous recordings with repeated signs, coarticulation, static signs, and non-signing movement.

## State and recovery

- Recognized words live in the frontend history service; the backend's 32-frame inference deque is transient per WebSocket connection.
- Undo, selected-word removal, clear, copy, and mode switching do not alter the model contract.
- Reconnect creates a fresh inference sequence but preserves the in-memory phrase. Stale socket messages and stale health-check responses are ignored.
- A language switch closes UzSL inference; switching back reconnects without clearing phrase history.
- Frontend caps send rate and buffered bytes. Backend permits one in-flight inference per connection and coalesces subsequent frame updates.

## Data collection privacy

The `/uzsl-data` page is separate from inference history. Capture requires an explicit consent checkbox and a start action. It stores only the 1,662-value vector plus timestamps and hand count in tab memory. Annotators can mark sign, transition, and non-sign segments; only sign segments with reviewed IDs enter isolated classification training. Entries can be deleted before export, and no automatic upload or persistent browser storage is used. The consent marker in an export records the collector's confirmation; it is not an electronic signature or proof of legal consent.
