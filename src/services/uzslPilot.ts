import type { UzslClassManifest } from './uzslLandmarkDataset';

export interface PilotItem {
  id: string;
  gloss: string;
  uzbek: string;
  evaluationOnly: boolean;
}

export interface PilotDecision {
  status: 'pending' | 'approved' | 'rejected';
  description: string;
  evaluationOnly: boolean;
}

export function pilotManifest(
  baseline: UzslClassManifest,
  items: readonly PilotItem[],
  decisions: Record<string, PilotDecision> = {},
  reviewer = '',
  draft = true
): UzslClassManifest {
  const code = reviewer.trim();
  if (!draft && (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,63}$/.test(code) || code.startsWith('REPLACE_'))) {
    throw new Error('Укажите код проверяющего без имени и контактов.');
  }
  const seen = new Set(baseline.classes.map(item => item.id));
  const additions = items.flatMap((item) => {
    if (seen.has(item.id)) throw new Error('Повтор идентификатора ' + item.id);
    seen.add(item.id);
    const choice = decisions[item.id];
    if (!draft && choice?.status !== 'approved') return [];
    if (!draft && !choice.description.trim()) throw new Error('Нужно описание жеста для ' + item.gloss);
    // A draft never upgrades a partially filled decision into a class that can be recorded.
    return [{
      id: item.id, gloss: item.gloss, description: choice?.description.trim() ?? '',
      reviewedBy: draft ? '' : code, reviewStatus: draft ? 'pending' as const : 'approved' as const,
      evaluationOnly: choice?.evaluationOnly ?? item.evaluationOnly,
    }];
  }).sort((a,b) => Number(a.evaluationOnly) - Number(b.evaluationOnly));
  if (!draft && !additions.some(row => !row.evaluationOnly)) {
    throw new Error('Нужен хотя бы один подтверждённый класс для расширения.');
  }
  return {
    ...baseline,
    modelVersion: 'pilot-1',
    reviewedBy: draft ? '' : code,
    classes: [...baseline.classes, ...additions],
  };
}
