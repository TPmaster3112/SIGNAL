import spec from '../../data/uzslResearch.json';
import { buildMotion, rankSuggestions } from './motion';

import { loadPinnedGraph } from '../pinnedOnnx';

export async function loadResearchModel(signal: AbortSignal, localFile?: File) {
  const session = await loadPinnedGraph({
    spec, weights: 'sign_model.pth', graph: 'research/uzsl.graph', input: 'motion', shape: [1, 60, 600],
  }, signal, localFile);
  return {
    async predict(frames: readonly Float32Array[]) {
      return rankSuggestions(await session.predict(buildMotion(frames)), spec.labels);
    },
    release: session.release,
  };
}
