# SIGNAL Expansion V6 — Overview

## Purpose
Expansion V6 defines SIGNAL's scalable recognition architecture specifications, scalable class manifests, reversible vocabulary partitioning, open-set unknown-class rejection interfaces, and theoretical scaling simulator on top of V1–V5.

## Production Isolation
- 50-class baseline (`0..49`) and checkpoint SHA-256 `af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065` remain untouched.
- `runtimeRoutingEnabled: false` and `productionConnected: false` across all V6 specifications and stubs.
- WebSocket `/ws/infer` and production inference remain completely unchanged.
