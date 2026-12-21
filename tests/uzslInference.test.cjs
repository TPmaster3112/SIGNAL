const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

function loadInferenceService(fetchImpl = async () => ({ ok: true, json: async () => ({ ready: true }) }), url = 'http://127.0.0.1:8000') {
  const timers = new Map();
  const intervals = new Map();
  const sockets = [];
  let nextTimerId = 1;

  class FakeWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    readyState = FakeWebSocket.CONNECTING;
    bufferedAmount = 0;
    onopen = null;
    onclose = null;
    onmessage = null;
    onerror = null;

    constructor(url) {
      this.url = url;
      sockets.push(this);
    }

    open() {
      this.readyState = FakeWebSocket.OPEN;
      this.onopen?.();
    }

    drop() {
      this.readyState = FakeWebSocket.CLOSED;
      this.onclose?.();
    }

    close(code) {
      this.closeCode = code;
      this.readyState = FakeWebSocket.CLOSING;
      this.readyState = FakeWebSocket.CLOSED;
      this.onclose?.();
    }

    sent = [];
    send(data) { this.sent.push(data); }

    deliver(data) {
      this.onmessage?.({ data: JSON.stringify(data) });
    }
  }

  const filename = path.join(__dirname, '..', 'src', 'services', 'uzslInference.ts');
  const source = fs.readFileSync(filename, 'utf8').replace(
    'import.meta.env',
    `({ VITE_UZSL_API_URL: ${JSON.stringify(url)} })`
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const serviceModule = { exports: {} };
  new Function(
    'exports', 'require', 'module', 'WebSocket', 'setTimeout', 'clearTimeout',
    'setInterval', 'clearInterval', 'fetch', compiled
  )(
    serviceModule.exports,
    require,
    serviceModule,
    FakeWebSocket,
    (callback, delay) => {
      const id = nextTimerId++;
      timers.set(id, { callback, delay });
      return id;
    },
    (id) => timers.delete(id),
    (callback, delay) => {
      const id = nextTimerId++;
      intervals.set(id, { callback, delay });
      return id;
    },
    (id) => intervals.delete(id),
    fetchImpl
  );

  return { ...serviceModule.exports, sockets, timers, intervals };
}

test('reconnect backoff advances, and stale socket messages are ignored', () => {
  const { uzslInferenceService: service, sockets, timers } = loadInferenceService();
  const received = [];
  service.onPrediction((message) => received.push(message));

  service.connect();
  const first = sockets[0];
  first.open();
  first.drop();
  let [timerId, timer] = [...timers.entries()][0];
  assert.equal(timer.delay, 1000);
  timers.delete(timerId);
  timer.callback();

  const second = sockets[1];
  first.deliver({ prediction: 'bahor', confidence: 0.9, bufferSize: 32 });
  assert.equal(received.length, 0);
  second.drop();
  [timerId, timer] = [...timers.entries()][0];
  assert.equal(timer.delay, 2000);

  second.deliver({ prediction: 'bahor', confidence: 0.9, bufferSize: 32 });
  assert.equal(received.length, 0);

  service.disconnect();
  assert.equal(timers.size, 0);
});

test('manual disconnect cancels pending reconnect timer', () => {
  const { uzslInferenceService: service, sockets, timers } = loadInferenceService();
  const states = [];
  service.subscribe((state) => states.push(state));
  service.connect();
  sockets[0].open();
  sockets[0].drop();
  assert.equal(timers.size, 1);

  service.disconnect();
  assert.equal(timers.size, 0);
  assert.equal(states.at(-1), 'disconnected');
});

test('ignores a delayed health failure from a socket replaced during language change', async () => {
  let resolveHealth;
  const pendingFetch = () => new Promise((resolve) => { resolveHealth = resolve; });
  const { uzslInferenceService: service, sockets, intervals, timers } =
    loadInferenceService(pendingFetch);

  service.connect();
  sockets[0].open();
  const healthCheck = [...intervals.values()][0].callback();
  await Promise.resolve();

  service.disconnect();
  service.connect();
  sockets[1].open();
  resolveHealth({ ok: false, json: async () => ({ ready: false }) });
  await healthCheck;

  assert.equal(sockets[1].readyState, 1);
  assert.equal(timers.size, 0);
});

test('remote inference stays closed until the explicit session opt-in, including after disconnect', () => {
  const { uzslInferenceService: service, sockets, timers } = loadInferenceService(undefined,'https://server.example/');
  service.connect();
  assert.equal(sockets.length, 0);
  service.allowServerForSession();
  assert.equal(sockets[0].url,'wss://server.example/ws/infer');
  sockets[0].open();
  service.sendFrame(Array(1662).fill(NaN),true);
  assert.equal(sockets[0].sent.length, 0);
  sockets[0].drop();
  const pending = [...timers.values()][0];
  service.disconnect();
  pending.callback();
  service.connect();
  assert.equal(sockets.length, 1);
});

test('accept only https or loopback inference endpoints and reject embedded credentials', () => {
  const { inferenceEndpoint } = loadInferenceService();
  for (const url of ['http://outside.example','file:///path','https://x@example.net','https://example.net?key=a','a']) {
    assert.equal(inferenceEndpoint(url), null);
  }
  assert.equal(inferenceEndpoint('http://localhost:8000').local, true);
  assert.equal(inferenceEndpoint('https://localhost.example').local, false);
});

test('invalid server content is discarded using browser-valid close codes', () => {
  for (const message of [{error:'oops'}, {prediction:'bahor',confidence:2,bufferSize:32},
                         {prediction:'bad label',confidence:.5,bufferSize:32}, []]) {
    const { uzslInferenceService: service, sockets } = loadInferenceService();
    const predictions=[];
    service.onPrediction(p=>predictions.push(p));
    service.connect();
    sockets[0].open();
    sockets[0].deliver(message);
    assert.deepEqual(predictions,[]);
    assert.ok(sockets[0].closeCode >= 3000 && sockets[0].closeCode < 5000);
  }
});
