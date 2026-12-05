# SIGNAL product research and decisions

Research checked on 27 November 2026. Product pages and company statements can change; this is a snapshot, not a market-size or competitor ranking.

## Patterns worth learning from

| Product      | Observed strength                                                                                                                                                                                                                             | SIGNAL decision                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NVIDIA Signs | A validated ASL library, 3D sign demonstrations, webcam feedback, and validation by fluent signers/interpreters.                                                                                                                              | Keep the hand illustration as brand art. Do not fabricate a 3D signer or unreviewed sign data; require language-specific, Deaf-led review before adding teaching content. |
| Lingvano     | Short lessons, quizzes, practice trainers, and adjustable video speed make learning structured and repeatable.                                                                                                                                | Added an opt-in spaced review queue for the user's own trained vocabulary. This does not claim to teach ASL, BSL, or another language.                                    |
| Hand Talk    | Language-specific dictionaries, 3D avatars, adjustable speed, offline access, favorites, and learning content.                                                                                                                                | Keep SIGNAL's catalog as an honest link directory. Do not present third-party resources or avatar output as SIGNAL translations.                                          |
| SLAIT        | Started as a general ASL translator and pivoted to interactive lessons after its team said available data, funding, and time were not enough for full translation; its narrower education use case matched what its technology could support. | Focus current SIGNAL on personal vocabulary, confirmed outputs, and practice instead of claiming full-sentence translation.                                               |

## Shutdowns and discontinuations: what evidence supports

### MotionSavvy

MotionSavvy developed UNI, a sign-to-text/speech product with a dedicated motion sensor and tablet. A 2014 report described a prototype with around 300 words and alphabet recognition, a planned $499 price, and an interest in institutional buyers. Its co-founder later published a closing account in 2023. In that first-person account, he attributes the company's eventual closure to later leadership failing to secure follow-on funding and maintain communication; the account also describes the original founders' loss of control. That explanation is the founder's view, not an independently audited post-mortem.

**Product risks SIGNAL should avoid:** making the core experience depend on special hardware; promising broader vocabulary than the model can support; relying on a single sales channel; and going silent when delivery or funding changes. SIGNAL currently uses a normal camera and has clear capability limits. It still needs an ongoing maintenance/funding plan before any public launch.

### SLAIT (pivot, not a confirmed shutdown)

SLAIT changed direction from broad translation to ASL learning. Its CEO told TechCrunch that the team did not have enough data to deliver full language translation and could not secure investment while its product remained unlaunched; the team judged its technology more suitable for lessons. This is a documented pivot, not evidence that the company shut down.

**Product risk SIGNAL should avoid:** spending effort on a high-stakes universal translator before having an ethically collected, language-specific, signer-diverse dataset and reliable independent evaluation.

### JW Library Sign Language app (product consolidation, not company failure)

The publisher announced that its standalone sign-language app would be discontinued, while its content moved into the main JW Library app with improved sign-language features. This is consolidation, not a failed company. It shows one way a standalone tool can lose its reason to exist: an existing broader product can absorb its core value.

**Product risk SIGNAL should avoid:** being only a thin list of external links. Its personal, on-device gesture vocabulary and custom practice should be valuable even when a directory link changes.

## Technical and community constraints

Sign languages are distinct languages, and grammar can use facial expressions and other non-manual cues. A hand-landmark-only model cannot safely claim complete sign-language understanding. Research has compared manual and non-manual components and documents the role each can play. This supports keeping SIGNAL's current recognition explicitly personal and experimental, with confirmation before a recognized word is spoken.

## Evidence and sources

- NVIDIA, [AI Platform for Teaching American Sign Language](https://blogs.nvidia.com/blog/ai-sign-language/).
- Lingvano, [ASL app feature listing](https://play.google.com/store/apps/details?id=com.lingvano.app).
- Hand Talk, [official app features](https://www.handtalk.me/en/app/) and [official plugin documentation](https://docs.handtalk.me/en/docs/introducao/).
- TechCrunch, [SLAIT pivots from sign translation to interactive lessons](https://techcrunch.com/2023/05/11/slait-pivots-from-translating-sign-language-to-ai-powered-interactive-lessons/).
- MotionSavvy co-founder Ryan Hait-Campbell, [first-person closing account](https://medium.com/@thisisrhc/what-happened-to-motionsavvy-651362016abe); TIME, [UNI product and prototype limitations](https://time.com/3529629/motionsavvy-deaf/).
- JW.org, [standalone app discontinued and content consolidated](https://www.jw.org/en/whats-new/JW-Library-Sign-Language-App-Discontinued/).
- LREC, [Evaluation of Manual and Non-manual Components for Sign Language Recognition](https://lrec-conf.org/proceedings/lrec2020/pdf/2020.lrec-1.745.pdf).

## Next evidence needed before claiming product-market fit

1. Interviews and usability sessions led with Deaf signers and local Deaf organizations; recruit and compensate participants.
2. Pick one local target use case and one sign language with community partners. Do not treat “top ten” as ten interchangeable datasets.
3. Collect licensed, consented, diverse signer examples with language, regional, and facial/body annotations.
4. Measure held-out signer accuracy, false activations, latency, low-light/background behavior, and failure recovery. Report uncertainty and participant mix.
5. Validate learning/translation content with fluent Deaf signers or qualified instructors, and create a sustainable maintenance and feedback process.
6. Run browser/device and accessibility QA, privacy/security review, and a public support/incident process before production.
