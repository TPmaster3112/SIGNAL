# SIGNAL Expansion V3 — Future Gesture Metadata

## Purpose
`src/types/uzslGestureRecord.ts` and `src/services/uzslGestureRecord.ts` define a strict metadata schema (`signal.uzsl.gesture-record`, v1) for documenting UzSL signs once reviewed by Deaf signers and UzSL linguists.

## Core Principles
- **No invented descriptions**: Undocumented concepts use `reviewStatus: "not_documented"` and omit phonological annotations.
- **No biometric or raw video storage**: `provenance.rawVideoStored` and `provenance.biometricStoragePermitted` must both be `false`.
- **Explicit review states**: `not_documented`, `awaiting_expert_review`, `reviewed`, `rejected`, `conflicting_evidence`.

## Adding Expert-Reviewed Metadata
A record may only use `reviewStatus: "reviewed"` when:
- `reviewedGloss` is non-empty.
- `reviewer.reviewerId` is provided.
- `sourceReferences` contains at least one source.
- `provenance.consentVerified` is `true`.
- Optional annotations (`handshape`, `handOrientation`, `movement`, `signingLocation`, `nonManualMarkers`) reflect verified evidence.
