# CAU 500+ UzSL dataset access check (2026-12-10)

This note records a read of the two papers named in the expansion handoff. It does not add a dataset, a class mapping, or a trained model.

Machine-readable status: `uzsl-service/training/cau500_access_blocked.json`.

Unsent access draft: `uzsl-service/DATA_PERMISSION_REQUEST_CAU.md`.

## What was inspected

| Item | Result |
| --- | --- |
| IST article page | https://www.ist-journal.uz/index.php/IST/article/view/1202 — one PDF galley, no supplementary dataset |
| IST PDF | https://www.ist-journal.uz/index.php/IST/article/download/1202/1074 — same file as the Zenodo deposit (5,617,717 bytes) |
| IST DOI | https://doi.org/10.5281/zenodo.22840569 resolves to Zenodo record 22840569 |
| IST Zenodo files | `IST-2026-01202.pdf` only. Resource type: journal article. Article license: CC-BY-4.0 |
| SIGNLY article page | https://reandpub.uz/konferensiya/en/article/view/598 — one PDF galley |
| SIGNLY DOI | https://doi.org/10.5281/zenodo.22814776 resolves to Zenodo record 22814776 |
| SIGNLY Zenodo files | One article PDF only (282,746 bytes). Resource type: conference paper. Article license: CC-BY-4.0 |
| Public code search | No dataset repository was linked from either paper |

The article license does not license the recordings. CC-BY-4.0 applies to the PDF text.

## What the IST paper actually says

Authors: Jasurbek Ergashev, Munira Rakhmatova, Mukhtor Eshimov. Supervisors named on the byline: Ibragim Atadjonov and Sajid Khan. Affiliation: Department of Computer Science, School of Engineering, Central Asian University, Tashkent. The work is based on their 2025 bachelor’s thesis at the same university.

Claims, which are not a download:

- More than 500 isolated gesture classes. The exact integer is not stated.
- Groups named in prose: greetings, personal pronouns, basic questions, common verbs, emotions, and numbers. No gloss list.
- HD webcam, 1280×720, 30 fps, mixed lighting, clothing, background, and camera angle.
- 130 normalized MediaPipe keypoints per frame, with x, y, and z.
- Sequences padded or resized to about 384 frames.
- Split 70% / 15% / 15%. The discussion states this was not a signer-independent split, and that per-class counts, the signer-level split, and signer demographics are not fully specified.
- Usability study n = 10 (project team and coursemates). That number is not a count of dataset signers. The signer count is not published.
- Final sentence of the conclusions: “The dataset is proprietary to the project team and is not released with this manuscript.”
- Limitations section: “the dataset is proprietary and not publicly released.”

No participant-separated evaluation is possible from the publication, because signer IDs and the partition files are not included.

## What the SIGNLY paper actually says

The same three authors describe a Flutter / Firebase learning app with TensorFlow Lite offline recognition “for a subset of the 500+ signs in our companion dataset [6].” The printed reference list contains items [1] through [5] only. Reference [6] is not printed and is not a URL. The paper also covers American Sign Language in the same app. The pilot is 10 university coursemates, not a documented recording cohort.

There is no second dataset. The companion set is the unpublished CAU set, and it was not attached.

## Feature comparison with SIGNAL

SIGNAL’s production contract, verified in `uzsl-service/backend/preprocess.py` and `uzsl-service/backend/config.py`:

- Raw frame: 1,662 values (468×3 face, 33×4 pose, 21×3 right hand, 21×3 left hand).
- Selected landmarks: lips, both hands, nose, and both eyes. `708 / 6 = 118` landmarks.
- Per frame the model sees normalized xy, first difference, and second difference: 118 × 2 × 3 = 708.
- Sequence length: 32. Center landmark: MediaPipe index 17.

`web_app/backend/preprocess.py` in `akkomron/uzslr-isolated-dynamic` is byte-identical to SIGNAL’s `preprocess.py` (SHA-256 `b4fd9d7eb909b1e1751a497431018b6ba8f273ce9ff764955fd4db8fc2601a59`). Upstream collection code expects local `frame-*.npy` files of shape `(1662,)` under `signer01`–`signer10`. That directory is not in the public Git tree. The public repository has no `LICENSE` file. Its dataset-prep README splits whole repetitions 80/10/10 by sign after collapsing signer folders, so the published split procedure is not participant-separated. Demo MP4s under `web_app/sign_videos/` are the same 50 class names already in production. They were not downloaded.

The CAU paper’s 130 xyz points and ~384-frame sequences do not identify which MediaPipe indices were kept. No adapter to `(32, 708)` was implemented.

## Class mapping

No source class list was published, so every mapping bucket below is empty on purpose.

| Mapping class | Count | Why |
| --- | --- | --- |
| Exact verified match | 0 | No Uzbek gloss, movement description, or clip was released |
| Potential synonym requiring review | 0 | English words in the prose are topic labels, not a synonym table |
| Regional variant | 0 | No regional labels were published |
| Ambiguous mapping | 0 | “thank you” and “sorry” are mentioned as a confusion pair, without Uzbek glosses or a SIGNAL ID. They were not assigned to vocabulary entries |
| Source class without a SIGNAL equivalent | 0 named | The paper claims 500+ classes and publishes 0 class names |
| SIGNAL concept without source data | 1,410 | The whole curated vocabulary, including the 50 production classes, has no sample from this source |

The 950 V7 batch IDs stay planning IDs. None became source-backed.

## Decision

| Question | Answer |
| --- | --- |
| Was the 500+ dataset obtained? | No |
| May SIGNAL train on it? | No. Proprietary, unreleased, and the described consent is for the authors’ project |
| Compatible classes ready for the V4 registry | 0 |
| New trainable classes | 0 |
| Experimental model trained | No |
| Held-out participant result | None |
| Production checkpoint | Unchanged. Expected SHA-256 `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065` |

The V4 dataset registry was not given a new approved entry. The existing draft registry row still has `sampleCount: 0`.
