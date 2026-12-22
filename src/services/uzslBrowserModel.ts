import spec from '../data/uzslBaseline.json';
import { loadPinnedGraph } from './pinnedOnnx';
import { streamBaseline } from './uzslBrowserStream';
import type { UzslPrediction } from './uzslInference';

export function openBaselineGraph(signal: AbortSignal, file?: File) {
  return loadPinnedGraph({
    spec, graph: 'models/baseline.graph', weights: 'best_model.pth',
    input: 'landmarks', shape: [32, 1662], disableOptimizations: true,
  }, signal, file);
}

export async function loadBrowserBaseline(
  signal: AbortSignal,
  notify: (value: UzslPrediction) => void,
  onError: (error: unknown) => void,
  file?: File,
) {
  const model = await openBaselineGraph(signal, file);
  return streamBaseline(model, spec.labels, notify, onError);
}
