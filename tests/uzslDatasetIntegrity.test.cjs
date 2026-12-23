const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const ts = require('typescript');

function loadTypeScript(filename, cache = new Map()) {
  const resolved = path.resolve(filename);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const source = fs.readFileSync(resolved, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      resolveJsonModule: true,
      esModuleInterop: true,
    },
  }).outputText;
  const loaded = { exports: {} };
  cache.set(resolved, loaded);
  const localRequire = (specifier) => {
    if (specifier.startsWith('.')) {
      const base = path.resolve(path.dirname(resolved), specifier);
      if (fs.existsSync(base) && fs.statSync(base).isFile()) {
        if (base.endsWith('.json')) return JSON.parse(fs.readFileSync(base, 'utf8'));
        return require(base);
      }
      if (fs.existsSync(`${base}.ts`)) return loadTypeScript(`${base}.ts`, cache);
      if (fs.existsSync(`${base}.json`)) return JSON.parse(fs.readFileSync(`${base}.json`, 'utf8'));
    }
    return require(specifier);
  };
  new Function('exports', 'require', 'module', compiled)(loaded.exports, localRequire, loaded);
  return loaded.exports;
}

const root = path.join(__dirname, '..');
const cache = new Map();
const vocab = loadTypeScript(path.join(root, 'src', 'data', 'uzslVocabulary.ts'), cache);
const integrity = loadTypeScript(path.join(root, 'src', 'services', 'uzslDatasetIntegrity.ts'), cache);
const datasetReg = loadTypeScript(path.join(root, 'src', 'services', 'uzslDatasetRegistry.ts'), cache);
const pipeline = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingPipeline.ts'), cache);
const trainCfg = loadTypeScript(path.join(root, 'src', 'services', 'uzslTrainingConfig.ts'), cache);

const SYNTHETIC_NOTE = 'SYNTHETIC TEST FIXTURE ONLY - never eligible as real training data';

function makeFrames(seed, frameCount = 10) {
  return Array.from({ length: frameCount }, (_, index) => ({
    timestampMs: index * 100,
    handCount: 2,
    landmarks: Array.from({ length: 1662 }, (__, channel) => (seed * 10 + index + channel) % 100),
  }));
}

function makeSyntheticUtterance(participant, utteranceIndex, gloss, source) {
  return {
    id: `synthetic-utterance-${utteranceIndex}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    language: 'uzsl',
    participantId: participant,
    sessionId: `synthetic-session-${utteranceIndex}`,
    consentConfirmed: true,
    source,
    boundaryMethod: 'human-marked',
    nominalSampleRateHz: 10,
    sourceId: 'synthetic-source-1',
    permissionId: 'synthetic-permission-1',
    consentRecordId: `synthetic-consent-${participant}`,
    frames: makeFrames(utteranceIndex + 1, 10),
    segments: [{ kind: 'sign', gloss, startFrame: 0, endFrame: 10 }],
  };
}

function makeSyntheticInput() {
  const source = 'SYNTHETIC test fixture (not real data)';
  const dataset = {
    schema: 'signal.uzsl.landmarks',
    schemaVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    vectorSize: 1662,
    utterances: [
      makeSyntheticUtterance('signer-s1', 1, 'bahor', source),
      makeSyntheticUtterance('signer-s2', 2, 'birga', source),
      makeSyntheticUtterance('signer-s3', 3, "bo'sh", source),
    ],
  };
  const authorization = {
    sources: [
      {
        sourceId: 'synthetic-source-1',
        sourceType: 'synthetic_fixture',
        verified: true,
        verificationRef: source,
        synthetic: true,
      },
    ],
    permissions: [
      {
        permissionId: 'synthetic-permission-1',
        sourceId: 'synthetic-source-1',
        basis: 'explicit_permission',
        status: 'active',
        verified: true,
        mlTrainingPermitted: true,
        grantedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    consents: ['signer-s1', 'signer-s2', 'signer-s3'].map((p) => ({
      consentRecordId: `synthetic-consent-${p}`,
      participantPseudonym: p,
      status: 'granted',
      verified: true,
      scope: 'landmark_training',
      grantedAt: '2026-01-01T00:00:00.000Z',
    })),
  };
  return {
    schema: 'signal.uzsl.dataset-integrity-input',
    schemaVersion: 1,
    datasetId: 'synthetic-integrity-dataset',
    datasetVersion: '0.0.1-synthetic',
    dataset,
    classManifest: integrity.buildIdentityClassManifest(),
    authorization,
    synthetic: true,
  };
}

test('stable identity contract derives deterministic, display-name-independent IDs and preserves 50-class baseline order', () => {
  const manifest = integrity.buildIdentityClassManifest();
  assert.equal(manifest.classes.length, 50);
  assert.deepEqual(
    manifest.classes.map((c) => c.classId),
    vocab.UZSL_50_WORDS.map((w) => w.id)
  );
  manifest.classes.forEach((entry, index) => {
    assert.equal(entry.outputIndex, index);
    assert.equal(entry.dictionaryConceptId, `uzsl:concept:${entry.classId}`);
    assert.equal(entry.signDefinitionId, `uzsl:signdef:v1:${entry.classId}`);
    assert.equal(entry.recognitionClassId, `uzsl:recognition-class:${entry.classId}`);
    assert.equal(entry.isBaseline, true);
  });
  assert.deepEqual(integrity.validateIdentityClassManifest(manifest), []);

  // IDs depend on stable class IDs, not gloss/display text.
  const renamedGloss = structuredClone(manifest);
  renamedGloss.classes[0].gloss = 'Renamed display gloss';
  assert.deepEqual(integrity.validateIdentityClassManifest(renamedGloss), []);
  assert.equal(renamedGloss.classes[0].dictionaryConceptId, manifest.classes[0].dictionaryConceptId);

  // Sample IDs are deterministic and change with segment identity.
  const a = integrity.sampleIdFor('ds-1', 'utt-1', 0, 'bahor');
  const b = integrity.sampleIdFor('ds-1', 'utt-1', 0, 'bahor');
  const c = integrity.sampleIdFor('ds-1', 'utt-1', 1, 'bahor');
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^uzsl:sample:[a-f0-9]{16}$/);
});

test('identity manifest rejects reordered baseline prefix, unapproved expanded classes, and tampered checkpoint SHA', () => {
  const manifest = integrity.buildIdentityClassManifest();
  const reordered = structuredClone(manifest);
  [reordered.classes[0], reordered.classes[1]] = [reordered.classes[1], reordered.classes[0]];
  assert.match(integrity.validateIdentityClassManifest(reordered).join('\n'), /baseline class IDs and order/);

  const badSha = structuredClone(manifest);
  badSha.baselineCheckpointSha256 = '0'.repeat(64);
  assert.match(integrity.validateIdentityClassManifest(badSha).join('\n'), /pinned production baseline/);

  const pendingExpansion = integrity.buildIdentityClassManifest([
    { classId: 'oila', gloss: 'Oila', reviewedBy: 'reviewer-1', description: '', reviewStatus: 'pending' },
  ]);
  assert.match(integrity.validateIdentityClassManifest(pendingExpansion).join('\n'), /reviewStatus="approved"/);

  const approvedExpansion = integrity.buildIdentityClassManifest([
    { classId: 'oila', gloss: 'Oila', reviewedBy: 'reviewer-1', description: 'Reviewed family sign', reviewStatus: 'approved' },
  ]);
  assert.deepEqual(integrity.validateIdentityClassManifest(approvedExpansion), []);
  assert.equal(approvedExpansion.classes[50].outputIndex, 50);
});

test('synthetic dataset builds a verified manifest that is valid but never training eligible', () => {
  const input = makeSyntheticInput();
  const result = integrity.buildDatasetIntegrity(input);
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.report.valid, true);
  assert.equal(result.report.trainingEligible, false);
  assert.equal(result.manifest.synthetic, true);
  assert.equal(result.manifest.trainingEligible, false);
  assert.equal(result.manifest.sampleCount, 3);
  assert.equal(result.manifest.participantCount, 3);
  assert.deepEqual(integrity.verifyDatasetIntegrityManifest(result.manifest), []);
  assert.match(SYNTHETIC_NOTE, /SYNTHETIC/);
});

test('missing, unverified, revoked, or non-ML permissions and unknown sources fail closed', () => {
  const cases = [
    ['no permission records', (i) => { i.authorization.permissions = []; }, /has no authorization record|No permission record/],
    ['unverified permission', (i) => { i.authorization.permissions[0].verified = false; }, /unverified/],
    ['revoked permission', (i) => { i.authorization.permissions[0].status = 'revoked'; }, /revoked/],
    ['no ML training permission', (i) => { i.authorization.permissions[0].mlTrainingPermitted = false; }, /does not permit ML training/],
    ['unverified source', (i) => { i.authorization.sources[0].verified = false; }, /source .* is unverified/],
    ['missing source record', (i) => { i.authorization.sources = []; }, /no verified source provenance/],
    ['unverified license basis', (i) => {
      i.authorization.permissions[0].basis = 'verified_license';
      i.authorization.permissions[0].licenseId = 'CC-BY-4.0';
      i.authorization.permissions[0].licenseVerified = false;
    }, /unverified license/],
  ];
  for (const [name, mutate, pattern] of cases) {
    const input = makeSyntheticInput();
    mutate(input);
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false, `${name} should fail`);
    assert.match(result.errors.join('\n'), pattern, name);
    assert.equal(result.manifest, undefined);
  }
});

test('missing, revoked, or unverified consent fails closed', () => {
  for (const [name, mutate, pattern] of [
    ['missing consent', (i) => { i.authorization.consents = i.authorization.consents.slice(1); }, /No consent record/],
    ['revoked consent', (i) => { i.authorization.consents[0].status = 'revoked'; }, /revoked/],
    ['pending consent', (i) => { i.authorization.consents[0].status = 'pending'; }, /not granted/],
    ['unverified consent', (i) => { i.authorization.consents[0].verified = false; }, /unverified/],
  ]) {
    const input = makeSyntheticInput();
    mutate(input);
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false, `${name} should fail`);
    assert.match(result.errors.join('\n'), pattern, name);
  }
});

test('malformed landmarks, non-finite values, invalid handCount, timestamps, and short/low-visibility segments are rejected', () => {
  {
    const input = makeSyntheticInput();
    input.dataset.utterances[0].frames[2].landmarks.pop();
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /must contain 1662 values/);
  }
  {
    const input = makeSyntheticInput();
    input.dataset.utterances[0].frames[2].landmarks[5] = Number.NaN;
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /finite numbers only/);
  }
  {
    const input = makeSyntheticInput();
    input.dataset.utterances[0].frames[2].timestampMs = input.dataset.utterances[0].frames[1].timestampMs;
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /strictly increasing/);
  }
  {
    const input = makeSyntheticInput();
    input.dataset.utterances[0].frames[2].handCount = 3;
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /handCount must be an integer/);
  }
  {
    const input = makeSyntheticInput();
    input.dataset.utterances[0].segments[0].endFrame = 7;
    input.dataset.utterances[0].segments.push({ kind: 'transition', gloss: '', startFrame: 7, endFrame: 10 });
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /at least 8 frames/);
  }
  {
    const input = makeSyntheticInput();
    for (const frame of input.dataset.utterances[0].frames.slice(0, 3)) frame.handCount = 0;
    const result = integrity.buildDatasetIntegrity(input);
    assert.equal(result.ok, false);
    assert.match(result.errors.join('\n'), /at least 75% of sign frames/);
  }
});

test('duplicate sample content is detected via canonical content hashes', () => {
  const input = makeSyntheticInput();
  // Replace utterance 2 frames with an exact copy of utterance 1 frames, different classId.
  const copy = structuredClone(input.dataset.utterances[0].frames);
  input.dataset.utterances[1].frames = copy;
  // Make the class the same to produce a duplicate content hash for the same class.
  input.dataset.utterances[1].segments[0].gloss = input.dataset.utterances[0].segments[0].gloss;
  const result = integrity.buildDatasetIntegrity(input);
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /Duplicate sample content hash/);
  assert.equal(result.report.duplicateGroups.length, 1);
  assert.equal(result.report.duplicateGroups[0].sampleIds.length, 2);
});

test('participant-independent split is deterministic, prevents leakage, and fails without enough participants', () => {
  const participants = ['signer-a', 'signer-b', 'signer-c', 'signer-d', 'signer-e', 'signer-f'];
  const policy = { ...integrity.DEFAULT_SPLIT_POLICY };
  const first = integrity.computeParticipantSplit(participants, policy);
  const second = integrity.computeParticipantSplit([...participants].reverse(), policy);
  assert.equal(first.ok, true);
  assert.deepEqual(first, second);
  const groups = [first.participantsBySplit.train, first.participantsBySplit.validation, first.participantsBySplit.test];
  for (let i = 0; i < groups.length; i += 1) {
    assert.ok(groups[i].length > 0);
    for (let j = i + 1; j < groups.length; j += 1) {
      assert.equal(groups[i].filter((p) => groups[j].includes(p)).length, 0);
    }
  }
  assert.equal(new Set(Object.values(first.assignments)).size, 3);

  const tooFew = integrity.computeParticipantSplit(['signer-a', 'signer-b'], policy);
  assert.equal(tooFew.ok, false);
  assert.match(tooFew.errors.join('\n'), /at least 3 distinct participants/);

  const leaky = integrity.computeParticipantSplit(participants, { ...policy, allowParticipantLeakage: true });
  assert.equal(leaky.ok, false);

  const badRatios = integrity.computeParticipantSplit(participants, { ...policy, testRatio: 0 });
  assert.equal(badRatios.ok, false);
});

test('manifest tampering and participant leakage in a supplied manifest are rejected', () => {
  const result = integrity.buildDatasetIntegrity(makeSyntheticInput());
  assert.equal(result.ok, true);
  const manifest = structuredClone(result.manifest);

  const tamperedHash = structuredClone(manifest);
  tamperedHash.datasetVersion = '9.9.9';
  assert.match(integrity.verifyDatasetIntegrityManifest(tamperedHash).join('\n'), /manifestSha256 does not match/);

  // Move one participant's sample into another split without changing the hash recomputation:
  // rebuild manifest hash after tampering to test leakage detection itself.
  const leaky = structuredClone(manifest);
  const sample = leaky.samples[0];
  const originalSplit = sample.split;
  const otherSplit = originalSplit === 'train' ? 'test' : 'train';
  sample.split = otherSplit;
  leaky.splitAssignments[sample.sampleId] = otherSplit;
  leaky.splits.sampleCountsBySplit[originalSplit] -= 1;
  leaky.splits.sampleCountsBySplit[otherSplit] += 1;
  delete leaky.manifestSha256;
  leaky.manifestSha256 = integrity.hashCanonicalObject(leaky);
  const errors = integrity.verifyDatasetIntegrityManifest(leaky).join('\n');
  assert.match(errors, /Participant leakage|appears in|is listed in .* but samples are in/);
});

test('dataset registry and training pipeline verify a supplied integrity manifest strictly while remaining backward compatible', () => {
  const built = integrity.buildDatasetIntegrity(makeSyntheticInput());
  assert.equal(built.ok, true);
  const manifest = built.manifest;
  const classIds = manifest.classManifest.classes.map((c) => c.classId);
  const registryEntry = {
    datasetId: manifest.datasetId,
    datasetVersion: manifest.datasetVersion,
    vocabularyManifestVersion: manifest.classManifest.manifestVersion,
    classManifest: classIds,
    featureSchemaVersion: 'mediapipe-holistic-1662-to-32x708-v1',
    sequenceLength: 32,
    featureDimensions: 708,
    rawVectorSize: 1662,
    sampleCount: manifest.sampleCount,
    classDistribution: manifest.classDistribution,
    participantCount: manifest.participantCount,
    participantSeparated: true,
    provenance: {
      source: SYNTHETIC_NOTE,
      consentVerified: true,
      biometricPiiStored: false,
      rawVideoStored: false,
      sampleRefs: manifest.samples.map((s) => ({
        sampleId: s.sampleId,
        participantId: s.participantPseudonym,
        sessionId: s.sessionId,
        classId: s.classId,
        frameCount: s.frameCount,
        consentConfirmed: true,
      })),
    },
    sha256: manifest.manifestSha256,
    validationReportRef: 'synthetic-integrity-report',
    createdAt: '2026-01-01T00:00:00.000Z',
    status: 'validated',
    parentDatasetVersion: null,
  };

  // Integrity binding succeeds for synthetic manifest only if status allows non-trainingEligible.
  // A validated registry entry requires a trainingEligible manifest, so synthetic fails there.
  const syntheticBinding = datasetReg.validateDatasetIntegrityBinding(registryEntry, manifest);
  assert.match(syntheticBinding.join('\n'), /requires a trainingEligible integrity manifest/);

  // Existing registry validation without an integrity manifest stays backward compatible.
  assert.deepEqual(datasetReg.validateDatasetRegistryEntry(registryEntry), []);

  // Pipeline dry_run with synthetic dataset and no manifest remains compatible.
  const config = trainCfg.TRAINING_PRESETS[0];
  const dryRun = pipeline.runTrainingPipeline({
    experimentId: 'synthetic-integrity-dryrun',
    dataset: datasetReg.INITIAL_DATASET_REGISTRY[0],
    config,
    executionMode: 'dry_run',
  });
  assert.equal(dryRun.overallStatus, 'dry_run_validated');

  // Supplying a mismatched integrity manifest fails the dataset verification stage.
  const mismatch = structuredClone(manifest);
  mismatch.datasetId = 'different-dataset';
  const failed = pipeline.runTrainingPipeline({
    experimentId: 'synthetic-integrity-mismatch',
    dataset: registryEntry,
    integrityManifest: mismatch,
    config,
    executionMode: 'dry_run',
  });
  assert.equal(failed.experiment.stageStatuses.dataset_verification, 'failed');
  assert.match(failed.experiment.validationErrors.join('\n'), /manifestSha256 does not match/);
});

test('TypeScript and Python produce identical canonical manifest SHA-256 for identical synthetic input', () => {
  const input = makeSyntheticInput();
  const tsResult = integrity.buildDatasetIntegrity(input);
  assert.equal(tsResult.ok, true, tsResult.errors.join('\n'));

  const pythonBin = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const script = [
    'import json, sys',
    'from training.dataset_integrity import build_dataset_integrity',
    'result = build_dataset_integrity(json.load(sys.stdin.buffer))',
    'print(json.dumps({"ok": result["ok"], "errors": result["errors"], "sha": (result.get("manifest") or {}).get("manifestSha256")}))',
  ].join('\n');
  const proc = spawnSync(pythonBin, ['-c', script], {
    cwd: path.join(root, 'uzsl-service'),
    input: JSON.stringify(input),
    encoding: 'utf8',
  });
  assert.ifError(proc.error);
  assert.equal(proc.status, 0, proc.stderr || proc.stdout);
  const pyResult = JSON.parse(proc.stdout.trim());
  assert.equal(pyResult.ok, true, pyResult.errors.join('\n'));
  assert.equal(pyResult.sha, tsResult.manifest.manifestSha256);
});

test('explicit scope, active consent and recorder cadence are required', () => {
  for (const edit of [
    (p) => delete p.authorization.consents[0].scope,
    (p) => p.authorization.consents[0].revokedAt = '2026-01-01',
    (p) => p.authorization.permissions[0].revokedAt = '2026-01-01',
    (p) => p.dataset.utterances[0].nominalSampleRateHz = 12,
    (p) => p.dataset.utterances[0].frames[1].timestampMs = 90,
  ]) {
    const input = makeSyntheticInput();
    edit(input);
    assert.equal(integrity.buildDatasetIntegrity(input).ok, false);
  }
});

test('evaluation-only and unrecognized recording purposes cannot pass training integrity', () => {
  for (const purpose of ['research-evaluation','other',null]) {
    const data = makeSyntheticInput();
    data.dataset.utterances[0].purpose = purpose;
    const result = integrity.buildDatasetIntegrity(data);
    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /recording purpose/);
  }
});

test('a growing roster never moves returning signers and remains identical to Python', () => {
  const group = n => Array.from({length:n}, (_,i) => 'fixture-' + String(i).padStart(2,'0'));
  const before = integrity.computeParticipantSplit(group(13));
  const reranked = integrity.computeParticipantSplit(group(14));
  assert.ok(group(13).some(p => before.assignments[p] !== reranked.assignments[p]));
  const prior = before.assignments;
  for (const people of [group(14), group(22).reverse(), group(40).slice(5), ['constructor', ...group(14)]]) {
    const split = integrity.computeParticipantSplit(people, undefined, prior);
    assert.equal(split.ok,true);
    assert.deepEqual(split, integrity.computeParticipantSplit([...people, ...people].reverse(), undefined, prior));
    for (const p of people) if (Object.hasOwn(prior,p)) assert.equal(split.assignments[p],prior[p]);
    const child = spawnSync('python3', ['-c', [
      'import json,sys',
      'from training.dataset_integrity import compute_participant_split',
      'ids,old=json.load(sys.stdin)',
      'print(json.dumps(compute_participant_split(ids,prior_assignments=old)))',
    ].join('\n')],{ cwd:path.join(root,'uzsl-service'),input:JSON.stringify([people,prior]),encoding:'utf8' });
    assert.equal(child.status,0,child.stderr);
    assert.deepEqual(JSON.parse(child.stdout),split);
  }
  assert.equal(integrity.computeParticipantSplit(before.participantsBySplit.train,undefined,prior).ok,false);
  assert.equal(integrity.computeParticipantSplit(group(5),undefined,{'fixture-02':'other'}).ok,false);
  assert.equal(integrity.computeParticipantSplit(group(5),undefined,{'name@test':'train'}).ok,false);
});

test('integrity verification cross-checks sample and participant maps even with a fresh digest', () => {
  const built = integrity.buildDatasetIntegrity(makeSyntheticInput()).manifest;
  for (const change of [
    m=>delete m.participantSplitAssignments, m=>m.participantSplitAssignments.extra='train',
    m=>m.participantSplitAssignments[m.splits.participantsBySplit.train[0]]='test',
    m=>m.participantCount++, m=>delete m.splitAssignments, m=>m.splitAssignments.unknown='test',
  ]) {
    const value=structuredClone(built);
    change(value);
    delete value.manifestSha256;
    value.manifestSha256=integrity.hashCanonicalObject(value);
    assert.ok(integrity.verifyDatasetIntegrityManifest(value).length);
  }
});

test('a versioned split plan binds the seed, actual assignments and unique prior digests', () => {
  const input = makeSyntheticInput();
  const initial = integrity.buildDatasetIntegrity(input).manifest.participantSplitAssignments;
  const swapped = Object.fromEntries(Object.entries(initial).map(([p, group]) =>
    [p, {train:'test',validation:'train',test:'validation'}[group]]));
  const manifest = integrity.buildDatasetIntegrity(input, swapped).manifest;
  assert.deepEqual(manifest.participantSplitAssignments,swapped);
  assert.ok(manifest.samples.every(row => row.split === swapped[row.participantPseudonym]));
  const plan = {seed:manifest.splits.seed, previousIntegritySha256:['a'.repeat(64)],
    assignmentsSha256:integrity.hashCanonicalObject(swapped)};
  for (const update of [{}, {seed:1}, {assignmentsSha256:'0'.repeat(64)}, {extra:true},
      {previousIntegritySha256:null}, {previousIntegritySha256:['1']}, {previousIntegritySha256:['a'.repeat(64),'a'.repeat(64)]}]) {
    manifest.splitPlan={...plan,...update};
    delete manifest.manifestSha256;
    manifest.manifestSha256=integrity.hashCanonicalObject(manifest);
    assert.equal(Boolean(integrity.verifyDatasetIntegrityManifest(manifest).length),Boolean(Object.keys(update).length));
  }
});

test('integrity requires a real face reference channel and matching hand slots for each sign',()=>{
  for(const edit of [v=>v.fill(0,51,53), v=>v.fill(0,1536,1599)]) {
    const data=makeSyntheticInput();
    for(const f of data.dataset.utterances[0].frames) edit(f.landmarks);
    const result=integrity.buildDatasetIntegrity(data);
    assert.equal(result.ok,false);
    assert.match(result.errors.join(' '), /landmark 17|handCount conflicts/);
  }
});

test('private classifier input digests must be paired, unique and cover the exact sign IDs',()=>{
  const base=integrity.buildDatasetIntegrity(makeSyntheticInput()).manifest;
  const [a,b]=base.authorizedSampleIds;
  for(const key of ['sampleXYSha256','sampleModelInputSha256']){
    base.contentHashes[key]=Object.fromEntries(base.authorizedSampleIds.map(id=>[id,integrity.hashCanonicalObject([key,id])]));
  }
  for(const change of [null,h=>delete h.sampleXYSha256,h=>delete h.sampleModelInputSha256[b],
    h=>h.sampleXYSha256.stale='1'.repeat(64),h=>h.sampleModelInputSha256[a]=h.sampleModelInputSha256[b],
    h=>h.sampleXYSha256[a]=['a'.repeat(64)],h=>h.sampleModelInputSha256='unexpected']) {
    const m=structuredClone(base);
    if(change) change(m.contentHashes);
    delete m.manifestSha256;
    m.manifestSha256=integrity.hashCanonicalObject(m);
    assert.equal(Boolean(integrity.verifyDatasetIntegrityManifest(m).length),Boolean(change));
    const probe=spawnSync('python3',['-c',[
      'import sys,json',
      'from training.dataset_integrity import verify_dataset_integrity_manifest',
      'print(int(bool(verify_dataset_integrity_manifest(json.load(sys.stdin)))))',
    ].join('\n')],{cwd:path.join(root,'uzsl-service'),input:JSON.stringify(m),encoding:'utf8'});
    assert.equal(probe.status,0,probe.stderr);
    assert.equal(probe.stdout.trim(),change?'1':'0');
  }
});
