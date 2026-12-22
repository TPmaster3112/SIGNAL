export const comparisonGroups = ['base','new','unknown'] as const;
type Group = typeof comparisonGroups[number];
type Counts = Record<string,number>;
type Choices = { predicted:Counts; accepted:Counts };
type Rate = { mean:number; minimum:number };
type Pair<T> = { legacy:T|null; expanded:T; participants:number };
type Row = Pair<Choices> & { group:Group; samples:number };
export interface ModelComparison {
  schema:'signal.uzsl.model-comparison';
  schemaVersion:1;
  legacyCheckpointSha256:string;
  expandedCheckpointSha256:string;
  calibrated:false;
  productionConnected:false;
  confidenceThreshold:number;
  marginThreshold:number;
  classes:Record<string,Row>;
  bySigner:Record<Group,Pair<Rate>|null>;
}

const object = (v:unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (v:unknown,k:string) => Object.prototype.hasOwnProperty.call(v,k);
const exact = (v:unknown,keys:readonly string[]) => object(v) &&
  Object.keys(v as object).length === keys.length && keys.every(k=>own(v,k));
const positive = (n:number) => Number.isSafeInteger(n) && n > 0;
const rate = (n:number) => Number.isFinite(n) && n >= 0 && n <= 1;
const sum = (counts:Counts) => Object.values(counts).reduce((n,x)=>n+x,0);
const get = (counts:Counts, key:string) => own(counts,key) ? counts[key] : 0;

function validChoices(c:Choices|null, samples:number, labels:Set<string>): c is Choices {
  return !!c && exact(c,['predicted','accepted']) && object(c.predicted) && object(c.accepted) &&
    Object.entries(c.predicted).every(([id,n])=>labels.has(id) && positive(n)) && sum(c.predicted)===samples &&
    Object.entries(c.accepted).every(([id,n])=>positive(n) && n<=get(c.predicted,id));
}

function validRate(r:Rate|null, participants:number, hits:number, total:number) {
  if (!r || !exact(r,['mean','minimum']) || !rate(r.mean) || !rate(r.minimum) || r.minimum>r.mean ||
      (participants===1 && r.mean!==r.minimum) || r.minimum > hits/total + 1e-12 ||
      (hits===total)!==(r.minimum===1) || (hits===0)!==(r.mean===0)) return false;
  if (participants===1 || participants===total) return Math.abs(r.mean-hits/total) < 1e-12;
  return r.mean <= (participants - 1 + r.minimum) / participants + 1e-12;
}

/** Accept only the aggregate output. Raw inputs and private comparison files have different schemas. */
export function validateComparison(value:unknown, baseline:readonly string[], sha:string):string[] {
  const report=value as ModelComparison;
  const invalid=['Нужна сводка comparison-summary.json от команды training.compare_models.'];
  if (!exact(report,['schema','schemaVersion','legacyCheckpointSha256','expandedCheckpointSha256',
    'calibrated','productionConnected','confidenceThreshold','marginThreshold','classes','bySigner']) ||
      report.schema!=='signal.uzsl.model-comparison' || report.schemaVersion!==1 ||
      report.legacyCheckpointSha256!==sha || typeof report.expandedCheckpointSha256!=='string' ||
      !/^[a-f0-9]{64}$/.test(report.expandedCheckpointSha256) || report.calibrated!==false ||
      report.productionConnected!==false || report.confidenceThreshold!==.75 || report.marginThreshold!==.15 ||
      !object(report.classes) || !exact(report.bySigner,comparisonGroups)) return invalid;
  const base=new Set(baseline);
  const known=new Set(baseline);
  const entries=Object.entries(report.classes);
  if (baseline.some(id=>!own(report.classes,id))) return invalid;
  for (const [id,row] of entries) {
    if (!/^[a-z0-9_']{1,128}$/.test(id) || !exact(row,['group','participants','samples','legacy','expanded']) ||
        !comparisonGroups.includes(row.group) || base.has(id)!==(row.group==='base') ||
        !positive(row.samples) || !positive(row.participants) || row.participants>row.samples) return invalid;
    if (row.group==='new') known.add(id);
  }
  for (const group of comparisonGroups) {
    const items=entries.filter(([,row])=>row.group===group);
    const stats=report.bySigner[group];
    if (!items.length) {
      if (stats!==null) return invalid;
      continue;
    }
    if (!stats || !exact(stats,['participants','legacy','expanded']) || !positive(stats.participants) ||
        stats.participants>items.reduce((n,[,row])=>n+row.participants,0)) return invalid;
    let total=0, oldHits=0, newHits=0;
    for (const [id,row] of items) {
      if (row.participants>stats.participants || !validChoices(row.expanded,row.samples,known)) return invalid;
      const hits=(c:Choices)=>group==='unknown' ? row.samples-sum(c.accepted) : get(c.predicted,id);
      total+=row.samples;
      newHits+=hits(row.expanded);
      if (group==='new') {
        if (row.legacy!==null) return invalid;
      } else {
        if (!validChoices(row.legacy,row.samples,base)) return invalid;
        oldHits+=hits(row.legacy);
      }
    }
    if (!Number.isSafeInteger(total) || !validRate(stats.expanded,stats.participants,newHits,total) ||
        (group==='new' ? stats.legacy!==null : !validRate(stats.legacy,stats.participants,oldHits,total))) return invalid;
  }
  return [];
}

export function comparisonRows(report:ModelComparison) {
  const entries=Object.entries(report.classes);
  const totals={legacy:new Map<string,number>(),expanded:new Map<string,number>()};
  // Precision includes false positives from *all* known classes, before any display filters.
  for (const [,row] of entries) {
    if (row.group==='unknown') continue;
    for (const name of ['legacy','expanded'] as const) {
      for (const [id,n] of Object.entries(row[name]?.predicted ?? {})) {
        totals[name].set(id,(totals[name].get(id) ?? 0)+n);
      }
    }
  }
  return entries.map(([id,row])=>{
    const control=row.group==='unknown';
    function stats(c:Choices, predictions:Map<string,number>) {
      const tp=get(c.predicted,id);
      const count=predictions.get(id) ?? 0;
      const rejected=row.samples-sum(c.accepted);
      return {
        correct:control ? rejected : tp, rejected,
        precision:control ? null : count ? tp/count : 0,
        recall:control ? null : tp/row.samples,
        f1:control ? null : 2*tp/(row.samples+count),
        errors:Object.entries(control ? c.accepted : c.predicted).filter(([other])=>other!==id)
          .sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])),
      };
    }
    return {id,group:row.group,participants:row.participants,samples:row.samples,
      legacy:row.legacy && stats(row.legacy,totals.legacy),expanded:stats(row.expanded,totals.expanded)};
  });
}
