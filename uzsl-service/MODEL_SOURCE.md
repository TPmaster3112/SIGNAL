# UzSL checkpoint provenance

SIGNAL includes the 50-class Uzbek Sign Language recognition checkpoint and its model/preprocessing implementation from the public `akkomron/uzslr-isolated-dynamic` repository, commit `23c8bdcac9fedde497626656d3656e8ff7477208`.

- Upstream: https://github.com/akkomron/uzslr-isolated-dynamic
- Upstream web app documentation: https://github.com/akkomron/uzslr-isolated-dynamic/blob/main/web_app/README.md
- Checkpoint SHA-256: `AF1880B34F2FD06D31159C4AA3ED753031961F06A5523DA7972C7576C8E49065`
- Model scope: 50 isolated, dynamic UzSL signs; each prediction needs both hands and a 32-frame sequence.
- The upstream repository does not expose a license file. The SIGNAL project owner states they have permission to use this model. This file records provenance; it does not grant upstream rights or cover upstream participant datasets/media.

SIGNAL does not include upstream participant recordings or sign demonstration videos. MediaPipe Holistic processes webcam frames in the user's browser; only numeric landmarks are sent to the separately started local inference service.
