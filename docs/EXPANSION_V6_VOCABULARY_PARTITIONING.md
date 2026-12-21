# SIGNAL Expansion V6 — Vocabulary Partitioning

## Strategies (`partitionVocabulary`)
- `flat`: Single global partition.
- `category`: Partitions using existing approved category metadata; flags `isComplete: false` if any class lacks a category.
- `hierarchical`: Uses **only** `isSignLanguageVerified` `broader`/`narrower` relations (never lexical similarity); flags `isComplete: false` when hierarchy metadata is missing.
- `sharded`: Configurable fixed-size shards (`shardSize`).

Every strategy guarantees a 100% reversible `reverseMapping` back to `(shardId, localIndex, globalIndex)`.
