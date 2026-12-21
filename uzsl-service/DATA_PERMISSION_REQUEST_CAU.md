# Dataset access request — Central Asian University 500+ UzSL set

Draft only. No message has been sent. No email address for the authors is published in either paper, so this draft is not addressed to a guessed inbox.

**To:** Jasurbek Ergashev, Munira Rakhmatova, and Mukhtor Eshimov, Department of Computer Science, School of Engineering, Central Asian University, Tashkent; supervisors Ibragim Atadjonov and Sajid Khan

**Regarding:**

- Ergashev, Rakhmatova, and Eshimov, “Comparative Evaluation of CNN-LSTM and Squeezeformer-Transformer Architectures for Real-Time Uzbek Sign Language Recognition,” *Innovation Science and Technology*, 2026, pp. 307–315. DOI: https://doi.org/10.5281/zenodo.22840569
- Ergashev, Rakhmatova, and Eshimov, “SIGNLY.UZ: A Gamified Mobile Platform for Uzbek Sign Language Learning and Offline Recognition,” *Konferensiya*, 2026, pp. 14–18. DOI: https://doi.org/10.5281/zenodo.22814776

Hello,

I maintain SIGNAL, an Uzbek Sign Language recognition project. The production system currently recognizes 50 isolated dynamic signs from MediaPipe Holistic landmarks (1,662 raw values per frame, resampled to 32 frames and 708 features). We read both papers and the Zenodo deposits. Each deposit contains only the article PDF. The IST manuscript states that the dataset is proprietary and is not released with the paper. We have not downloaded recordings, reconstructed samples, or trained a model from the description.

If you are willing to consider a research transfer, we need written answers to the following before any file is sent:

1. Whether any recordings or landmark files (including a small representative sample of landmark files) can be shared, and the exact class count, class manifest and sign glosses in Uzbek and English, sample counts, signer count, and file format.
2. The MediaPipe landmark index list behind the reported 130 keypoints, the feature schema and preprocessing code, the coordinate frame, and whether the original 1,662-value Holistic frames still exist. SIGNAL cannot invent a conversion from 130 xyz points and variable-length sequences into its 1,662-value, 32-frame contract.
3. Whether participants' consent permits transfer to SIGNAL, model training, derived checkpoints, and which uses are allowed: private research, a public demo, or commercial use.
4. Whether signer identifiers and a signer-disjoint train/validation/test partition can be included. The published 70/15/15 split is described as not signer-independent, and SIGNAL will not train on a split that can leak the same person into training and test.
5. The license text, attribution, retention rules, and whether raw video, landmarks, or trained weights may be stored or redistributed.
6. Confirmation that American Sign Language material used in SIGNLY.UZ is separated from Uzbek Sign Language labels. SIGNAL will not treat ASL signs as UzSL.

If the existing consent does not cover this transfer, please do not send the recordings. We will keep the current 50-class production model unchanged.

Thank you.

SIGNAL maintainers
