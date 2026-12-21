# Dataset access and permission request

Draft only. No message has been sent.

**To:** the maintainer of [`akkomron/uzslr-isolated-dynamic`](https://github.com/akkomron/uzslr-isolated-dynamic)

Hello,

I maintain SIGNAL, an Uzbek Sign Language (UzSL) recognition project. We have restored the compatible 50-class checkpoint, but do not have the original participant recordings. Your repository describes a 50-class dynamic dataset collected with signers and shows `.npy` landmark preparation; the public repository does not state a dataset license or provide the source participant sequences. We have not used the preview GIFs or attempted to obtain private records.

Would you be willing to clarify whether the original landmark sequences can be made available to SIGNAL for research and model training? Before receiving or processing any data, we need written confirmation of:

1. Which records and class labels are available, and their exact format, participant/session metadata, class list, and train/test split history.
2. Whether participants' consent permits transfer to SIGNAL, model training, derived checkpoint creation, and the intended use of those checkpoints (research, public demo, or commercial use).
3. Whether raw records may be stored, transformed to landmarks, shared with authorized collaborators, or redistributed; any retention/deletion conditions; and whether publication of model weights is permitted.
4. Required attribution, citation, license text, and restrictions for the dataset, code, and trained model.
5. Whether signer-disjoint participant IDs and the original official train/validation/test partitions can be retained so SIGNAL can avoid participant leakage and evaluate fairly.

We will keep the existing production checkpoint as fallback, preserve your original class definitions and provenance, and will not publish raw data or derived weights outside the rights you explicitly grant. If the existing consent does not cover transfer or this use, we will not use the recordings.

Thank you for your work on documenting UzSL data collection and recognition.

SIGNAL maintainers
