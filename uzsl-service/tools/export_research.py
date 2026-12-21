"""Build a weight-free ONNX graph for a pinned, independent, opt-in UzSL experiment.

Architecture adapted from Sayfullo Bo'rixonzoda (MIT, 2026).
See public/licenses/uzsl-research-mit.txt. Never imports upstream Python.
"""
import argparse
import hashlib
import io
import json
import zipfile
from pathlib import Path

import onnx
import torch
from onnx import external_data_helper
from torch import nn

ROOT = Path(__file__).resolve().parents[2]
REV = "2fec9468f37f772b16a35a81cd3cf8d8aa7d15c6"
URL = f"https://raw.githubusercontent.com/sayfullo1994sm-byte/uzbek-sign-language-ai/{REV}/models/sign_model.pth"
DIGEST = "a92f6bab76a7f6021c8bff3f7c3c3c2a1854c34a346c1a0c510134cbd545508d"
SIZE = 18_442_338
CONFIG = dict(seq_length=60, raw_feature_dim=300, model_input_dim=600, hidden_dim=256, num_classes=1456)


class ResearchClassifier(nn.Module):
    def __init__(self):
        super().__init__()
        self.input_norm = nn.LayerNorm(600)
        self.conv_block = nn.Sequential(*[
            layer for width in (600, 384) for layer in (
                nn.Conv1d(width, 384, 3, padding=1), nn.BatchNorm1d(384), nn.SiLU(), nn.Dropout(0.15)
            )
        ])
        self.gru = nn.GRU(384, 256, num_layers=2, batch_first=True, bidirectional=True, dropout=0.2)
        self.attention = nn.Linear(512, 1)
        self.classifier = nn.Sequential(nn.Linear(1024, 512), nn.BatchNorm1d(512), nn.SiLU(),
                                        nn.Dropout(0.25), nn.Linear(512, 1456))

    def forward(self, inputs):
        conv = self.conv_block(self.input_norm(inputs).transpose(1, 2))
        hidden, _ = self.gru(conv.transpose(1, 2))
        pooled = (hidden * self.attention(hidden).softmax(dim=1)).sum(dim=1)
        return self.classifier(torch.cat((pooled, hidden.max(dim=1).values), dim=1))


def verified_model(raw):
    if len(raw) != SIZE or hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Unexpected research checkpoint")
    checkpoint = torch.load(io.BytesIO(raw), weights_only=True, map_location="cpu")
    if any(checkpoint[key] != value for key, value in CONFIG.items()):
        raise ValueError("Research model dimensions changed")
    names = [checkpoint["classes"][index]["word"] for index in range(1456)]
    if len(set(names)) != 1456 or not all(name.strip() for name in names):
        raise ValueError("Missing or duplicate class names")
    network = ResearchClassifier().eval()
    network.load_state_dict(checkpoint["model_state"], strict=True)
    if not all(torch.isfinite(tensor).all() for tensor in network.state_dict().values()):
        raise ValueError("Invalid parameters")
    return network, names


def build_graph(network, raw):
    # Preserve GRU weights exactly. ONNX performs the gate reorder in the graph.
    output = io.BytesIO()
    torch.onnx.export(network, torch.zeros(1, 60, 600), output, opset_version=17,
                      do_constant_folding=False, input_names=["motion"], output_names=["logits"])
    graph = onnx.load_model_from_string(output.getvalue())
    onnx.checker.check_model(graph)
    # The pinned archive stores each parameter uncompressed. Reference the original
    # bytes directly. The browser cannot deserialize or execute a Python checkpoint.
    ranges = []
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        for entry in archive.infolist():
            if "/data/" not in entry.filename or entry.compress_type != zipfile.ZIP_STORED:
                continue
            header = entry.header_offset
            name_len = int.from_bytes(raw[header + 26:header + 28], "little")
            extra_len = int.from_bytes(raw[header + 28:header + 30], "little")
            start = header + 30 + name_len + extra_len
            ranges.append((start, start + entry.file_size))
    for tensor in graph.graph.initializer:
        blob = tensor.raw_data
        # The recurrent parameters may be views into one shared storage.
        offset = next((pos for start, end in ranges
                       if (pos := raw.find(blob, start, end)) >= 0), -1)
        if not blob or offset < 0:
            raise ValueError(f"Unexpected initializer: {tensor.name}")
        external_data_helper.set_external_data(tensor, "sign_model.pth", offset, len(blob))
        tensor.ClearField("raw_data")
    result = graph.SerializeToString()
    if len(result) > 100_000:
        raise ValueError("Unexpected size for graph without weights")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--out", type=Path, default=ROOT / "public" / "research")
    args = parser.parse_args()
    raw = args.checkpoint.read_bytes()
    model, names = verified_model(raw)
    graph = build_graph(model, raw)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "uzsl.graph").write_bytes(graph)
    metadata = {"url": URL, "sha256": DIGEST, "bytes": SIZE,
                "graphSha256": hashlib.sha256(graph).hexdigest(), "labels": names}
    (ROOT / "src" / "data" / "uzslResearch.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Graph without weights: {len(graph)} bytes, {len(names)} independent outputs.")


if __name__ == "__main__":
    main()
