"""Shared closed-set scores. Rows are truth and columns are top-1 predictions."""
import numpy as np


def _scores(confusion):
    per_class, supported = [], []
    for index in range(confusion.shape[0]):
        tp = int(confusion[index, index])
        support = int(confusion[index].sum())
        predicted = int(confusion[:, index].sum())
        precision = recall = f1 = None
        if support:
            precision = tp / predicted if predicted else 0.0
            recall = tp / support
            f1 = 2 * tp / (support + predicted)
            supported.append(f1)
        per_class.append({"precision": precision, "recall": recall, "f1": f1, "support": support})
    count = int(confusion.sum())
    return {"accuracy": int(confusion.trace()) / count if count else None,
            "macroF1": float(np.mean(supported)) if supported else None,
            "perClass": per_class, "confusion": confusion}


def metrics_for(y_true, y_pred, class_count):
    if type(class_count) is not int or class_count < 1:
        raise ValueError("Invalid class count")
    confusion = np.zeros((class_count, class_count), dtype=np.int64)
    for actual, predicted in zip(y_true, y_pred, strict=True):
        if any((type(i) is not int and not isinstance(i, np.integer)) or not 0 <= i < class_count
               for i in (actual, predicted)):
            raise ValueError("Class index outside the model vocabulary")
        confusion[actual, predicted] += 1
    return _scores(confusion)


def class_metrics(y_true, y_pred, labels):
    lookup = {label: index for index, label in enumerate(labels)}
    if not labels or len(lookup) != len(labels):
        raise ValueError("Expected unique scoring labels")
    # While comparing one subset, count predictions outside it as errors.
    confusion = np.zeros((len(labels), len(labels) + 1), dtype=np.int64)
    for actual, predicted in zip(y_true, y_pred, strict=True):
        if actual not in lookup:
            raise ValueError("Truth class outside the scored labels")
        confusion[lookup[actual], lookup.get(predicted, len(labels))] += 1
    scores = _scores(confusion)
    return {
        "accuracy": scores["accuracy"], "macroF1": scores["macroF1"],
        "perClass": dict(zip(labels, scores["perClass"], strict=True)),
        "confusionMatrix": {"labels": [*labels, "outside_scored_labels"],
                            "rowsActualColumnsPredicted": confusion.tolist()},
    }
