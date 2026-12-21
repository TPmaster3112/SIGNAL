# SIGNAL Expansion V7 — Data Source Inventory

## Findings
No publicly downloadable, explicitly licensed dynamic UzSL video or MediaPipe Holistic landmark dataset (1,662-dim / 32-frame) was found for direct reuse without permission.

| Source | Type | Classes | License / Access | Decision |
| --- | --- | --- | --- | --- |
| `akkomron/uzslr-isolated-dynamic` | Dynamic UzSL | 50 (10 signers) | No visible LICENSE; no raw participant recordings exposed | Origin of restored 50-class baseline checkpoint only |
| `Mrkomiljon/uzbek-sign-language` | UzSL Alphabet-only (static images) | 28 | No visible LICENSE | Excluded (static alphabet incompatible with 32-frame dynamic model) |
| Kayumov & Kayumova (`inlibrary.uz`) | UzSL Fingerspelling paper | 30 | Academic paper only; no downloadable dataset | Permission & data unavailable |
| Sharoit Plus UzSL Dictionary (`sharoitplus.uz`) | Community UzSL dictionary & mobile app | Unspecified | No public ML dataset download or license | Potential partner for Deaf review & consented collection; never scrape |
| `kaharjan/uzb-dict-words` | Spoken/written Uzbek text | 31,988 | GPL-3.0 | Optional text lookup archive only; not UzSL |
| CAU IST 2026 (`10.5281/zenodo.22840569`) | Paper claiming a proprietary 500+ class landmark set | Exact count unpublished | Article PDF is CC-BY-4.0; dataset explicitly not released | Not obtained. 130 xyz points and ~384-frame sequences are not the SIGNAL `(32, 708)` contract |
| SIGNLY.UZ (`10.5281/zenodo.22814776`) | Paper citing the same companion set | Exact count unpublished | Article PDF only; reference [6] has no dataset URL | Not obtained. App also covers ASL, which is excluded |
| WLASL / MS-ASL | American Sign Language (ASL) | 2,000 | External ASL research terms | Strictly excluded (not UzSL) |
