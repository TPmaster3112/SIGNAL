"""Count predictions without exporting recording identifiers or individual scores."""
from collections import Counter, defaultdict
from math import fsum

from backend.config import DEFAULT_SIGNS
from .evidence import CONFIDENCE_THRESHOLD, MARGIN_THRESHOLD, rejected


def _distribution(scores):
    return {"mean": fsum(scores) / len(scores), "minimum": min(scores)}


def _choices(logits, labels, size):
    if tuple(logits.shape) != (size, len(labels)):
        raise ValueError("Comparison output does not match examples and classes")
    refused = rejected(logits).tolist()
    return [(labels[i], reject) for i, reject in zip(logits.argmax(dim=1).tolist(), refused, strict=True)]


def summarize(labels, controls, truth, people, legacy_logits, candidate_logits, *, legacy_digest, candidate_digest):
    """Same held-out samples for both checkpoints. New labels are scored only on the candidate."""
    groups = {"base": DEFAULT_SIGNS, "new": labels[len(DEFAULT_SIGNS):], "unknown": controls}
    group_of = {label: group for group, items in groups.items() for label in items}
    if (labels[:len(DEFAULT_SIGNS)] != DEFAULT_SIGNS or len(group_of) != len(labels) + len(controls)
            or set(group_of) != set(truth) or len(people) != len(truth)):
        raise ValueError("Expected exactly the reviewed classes and complete held-out coverage")
    choices = {"legacy": _choices(legacy_logits, DEFAULT_SIGNS, len(truth)),
               "expanded": _choices(candidate_logits, labels, len(truth))}
    classes = {}
    signers = {}
    indices = defaultdict(list)
    for i, label in enumerate(truth):
        indices[label].append(i)
    for group, items in groups.items():
        if not items:
            signers[group] = None
            continue
        attempts = Counter()
        hits = {name: Counter() for name in choices}
        for label in items:
            ids = indices[label]
            attempts.update(people[i] for i in ids)
            row = {"group": group, "samples": len(ids), "participants": len({people[i] for i in ids})}
            for name, predictions in choices.items():
                if group == "new" and name == "legacy":
                    row[name] = None
                    continue
                raw, accepted = Counter(), Counter()
                for i in ids:
                    prediction, reject = predictions[i]
                    raw[prediction] += 1
                    if not reject:
                        accepted[prediction] += 1
                    # Primary accuracy uses ordinary top-1. For controls a hit means rejection.
                    hit = reject if group == "unknown" else prediction == label
                    hits[name][people[i]] += int(hit)
                row[name] = {"predicted": dict(raw), "accepted": dict(accepted)}
            classes[label] = row
        rates = {"participants": len(attempts)}
        for name, correct in hits.items():
            rates[name] = (None if group == "new" and name == "legacy" else
                           _distribution([correct[p] / n for p, n in attempts.items()]))
        signers[group] = rates
    return {"schema": "signal.uzsl.model-comparison", "schemaVersion": 1,
            "legacyCheckpointSha256": legacy_digest, "expandedCheckpointSha256": candidate_digest,
            "calibrated": False, "productionConnected": False,
            "confidenceThreshold": CONFIDENCE_THRESHOLD, "marginThreshold": MARGIN_THRESHOLD,
            "classes": classes, "bySigner": signers}
