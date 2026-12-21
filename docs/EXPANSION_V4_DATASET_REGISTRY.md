# SIGNAL Expansion V4 — Dataset Registry

## Lifecycle
`draft` → `imported` → `validated` → `approved_for_training` → `archived`

## Integrity Rules
- Empty datasets (`sampleCount === 0`) cannot transition to `imported`, `validated`, or `approved_for_training`.
- `validated` requires `sampleCount > 0`, `participantCount >= 3`, `provenance.consentVerified === true`, `validationReportRef`, and matching 64-character `sha256`.
- `approved_for_training` requires `participantSeparated === true` and explicit `reviewerApproved === true`.
- Raw video and personal biometric PII storage remain strictly `false`.
- `compareDatasetVersions` computes added/removed classes, sample deltas, class balance changes, metadata changes, and validation differences.
