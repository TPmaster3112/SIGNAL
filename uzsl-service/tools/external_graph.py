"""Package a static ONNX graph using existing, digest-pinned, uncompressed tensor storage."""
import io
import zipfile

import onnx
from onnx import external_data_helper


def externalize(graph, raw, filename, max_size=100_000):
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
        external_data_helper.set_external_data(tensor, filename, offset, len(blob))
        tensor.ClearField("raw_data")
    result = graph.SerializeToString()
    if len(result) > max_size:
        raise ValueError("Unexpected size for graph without weights")
    return result


def inspect_graph(graph, raw, filename, max_size=100_000, *, optimize=True):
    network = onnx.load_model_from_string(graph)
    assert len(graph) < max_size and network.graph.initializer
    for parameter in network.graph.initializer:
        assert not parameter.raw_data and parameter.data_location == onnx.TensorProto.EXTERNAL
        fields = {item.key: item.value for item in parameter.external_data}
        assert fields["location"] == filename
        start, size = int(fields["offset"]), int(fields["length"])
        assert start >= 0 and size > 0 and start + size <= len(raw)
        parameter.raw_data = raw[start:start+size]
        parameter.data_location = onnx.TensorProto.DEFAULT
        del parameter.external_data[:]
    onnx.checker.check_model(network)
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    if not optimize:
        # ORT 1.20 MatMulBnFusion rewrites this batch of matrix products into a rank-2 Gemm.
        options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    return ort.InferenceSession(network.SerializeToString(), options, providers=["CPUExecutionProvider"])
