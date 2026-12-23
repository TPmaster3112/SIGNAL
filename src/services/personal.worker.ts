import { evaluateVocabulary, recognizeGesture } from './recognition';
import type { PersonalJob, PersonalReply } from './personalWorker';

function send(message: PersonalReply) {
  self.postMessage(message);
}

self.onmessage = ({ data }: MessageEvent<PersonalJob>) => {
  if (data.kind === 'compare') {
    const report = evaluateVocabulary(data.templates, data.config, percent => send({ kind:'progress', percent }));
    send({ kind:'compare', report });
  } else {
    const match = recognizeGesture(data.frames, data.templates, data.config);
    send({ kind:'recognize', match });
  }
};
