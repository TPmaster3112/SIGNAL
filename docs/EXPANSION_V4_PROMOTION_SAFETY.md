# SIGNAL Expansion V4 — Promotion Safety

## Promotion Gates (`src/services/uzslModelPromotion.ts`)
`evaluatePromotionEligibility` and `proposeModelPromotion` require:
1. Non-baseline model artifact with valid schema and 50-class prefix compatibility.
2. Verified 64-character `checkpointSha256`.
3. Validated or training-approved dataset with `consentVerified: true`.
4. Held-out, participant-separated `evaluationReport`.
5. `compatibilityStatus === 'compatible'` and `approvalStatus === 'approved'`.
6. Explicit `approverId`.

## Non-Deployment Guarantee
`proposeModelPromotion` outputs a `signal.uzsl.proposed-deployment-manifest` with `autoDeploy: false` and `productionReplaced: false`. Production inference remains on `uzsl-baseline-50`.
