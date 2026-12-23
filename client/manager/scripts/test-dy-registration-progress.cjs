const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const flush = () => new Promise(resolve => setImmediate(resolve));
const base = '../src/app/(console)/integration/dy-inventory/';
function compile(file, deps, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, base, file), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(id => deps[id], mod, mod.exports, ...Object.values(globals));
  return mod.exports;
}
const batchView = compile('registration-batch-view.ts', {});
function panelHTML(value) {
  const { RegistrationBatchPanel } = compile('RegistrationBatchPanel.tsx', {
    'react/jsx-runtime': require('react/jsx-runtime'), antd: require('antd'),
    './useRegistrationBatch': {
      deviceName: (name, index, total) => name && total > 1 ? `${name}-${index + 1}` : name,
      isBatchActive: row => ['queued', 'running', 'stopping'].includes(row.status),
    },
    './registration-batch-view': batchView,
    './registration-batch.module.css': { default: {} },
  });
  return require('react-dom/server').renderToStaticMarkup(require('react').createElement(RegistrationBatchPanel, { batch: value, stopping: false, onStop() {}, onViewInventory() {} }));
}
function harness(api = {}) {
  const slots = [], timers = new Map(), pendingEffects = [];
  let index = 0, timerId = 0, writes = 0, uuid = 0;
  const changed = (old, deps) => !old || deps.some((value, i) => value !== old.deps[i]);
  const react = {
    useState(initial) { const n = index++; if (!(n in slots)) slots[n] = initial; return [slots[n], value => { writes++; slots[n] = typeof value === 'function' ? value(slots[n]) : value; }]; },
    useRef(initial) { const n = index++; if (!(n in slots)) slots[n] = { current: initial }; return slots[n]; },
    useCallback(fn, deps) { const n = index++; if (changed(slots[n], deps)) slots[n] = { deps, fn }; return slots[n].fn; },
    useEffect(fn, deps) { const n = index++, old = slots[n]; if (changed(old, deps)) pendingEffects.push(() => { old?.cleanup?.(); slots[n] = { deps, cleanup: fn() }; }); },
  };
  const mod = compile('useRegistrationBatch.ts', {
    react, axios: { isAxiosError: e => !!e?.isAxiosError },
    './registration-batch-view': batchView,
    './api': {
      createDYRegistrationProgressId: () => `uuid-${++uuid}`,
      getDYRegistrationBatches: async () => [],
      getDYRegistrationBatch: async () => null,
      createDYRegistrationBatch: async input => batch(input.batch_id, { name: input.name, total: input.count, counts: { queued: input.count, running: 0, succeeded: 0, failed: 0, skipped: 0, unknown: 0 }, devices: [] }),
      ...api,
      registerDYDevice: () => { throw new Error('The browser must never register individual devices'); },
    },
  }, { setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id) });
  const render = () => { index = 0; const value = mod.useRegistrationBatch(); pendingEffects.splice(0).forEach(fn => fn()); return value; };
  render();
  return {
    render, ready: async () => { await flush(); return render(); },
    tick: async () => { const tasks = [...timers.values()]; timers.clear(); tasks.forEach(fn => fn()); await flush(); },
    timerCount: () => timers.size, unmount: () => slots.forEach(s => s?.cleanup?.()), writes: () => writes,
  };
}
function batch(id = 'batch-1', extra = {}) {
  return { id, name: 'test', status: 'running', started_at: '2026-12-08T00:00:00Z', updated_at: '2026-12-08T00:00:00Z', devices: [{ id: 'progress-1', status: 'running' }], ...extra };
}

test('progress and batch IDs use randomUUID with an HTTP-compatible RFC4122 fallback', () => {
  const deps = { '@/utils/axios': {} };
  assert.equal(compile('api.ts', deps, { crypto: { randomUUID: () => 'native-uuid' } }).createDYRegistrationProgressId(), 'native-uuid');
  let value = 0;
  const fallback = compile('api.ts', deps, { crypto: { getRandomValues: bytes => { bytes.fill(++value); return bytes; } } });
  const first = fallback.createDYRegistrationProgressId(), second = fallback.createDYRegistrationProgressId();
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, second);
});

test('batch API forwards the complete batch in one request and exposes list, detail and stop', async () => {
  const calls = [];
  const api = compile('api.ts', { '@/utils/axios': { instance: {
    post: async (...args) => { calls.push(args); return { data: { data: batch() } }; },
    get: async (...args) => { calls.push(args); return { data: { data: args[0].endsWith('/batches') ? { items: [batch()] } : null } }; },
  }, unwrapApiResponse: r => r.data } });
  const input = { batch_id: 'uuid', name: 'test', count: 10, device: { platform: 'MacIntel' } };
  await api.createDYRegistrationBatch(input);
  assert.deepEqual(calls[0], ['/integration/dy-device/register/batches', input]);
  assert.equal((await api.getDYRegistrationBatches()).length, 1);
  assert.equal(await api.getDYRegistrationBatch('a/b'), null);
  assert.equal(calls[2][0], '/integration/dy-device/register/batches/a%2Fb');
  await api.stopDYRegistrationBatch('batch-1');
  assert.equal(calls[3][0], '/integration/dy-device/register/batches/batch-1/stop');
});

test('opening or refreshing the page restores the active server batch without issuing registrations', async () => {
  let posts = 0;
  const api = { getDYRegistrationBatches: async () => [batch('finished', { status: 'completed' }), batch('active')], createDYRegistrationBatch: async () => { posts++; } };
  const first = harness(api); await first.ready();
  assert.equal(first.render().batch.id, 'active'); assert.equal(first.render().tracking, true); first.unmount();
  const restored = harness(api); await restored.ready();
  assert.equal(restored.render().batch.id, 'active'); assert.equal(posts, 0); restored.unmount();
});

test('submitting ten devices only sends one batch and double clicks do not duplicate it', async () => {
  const create = deferred(), inputs = [];
  const h = harness({ createDYRegistrationBatch: input => { inputs.push(input); return create.promise; } });
  await h.ready();
  const job = h.render().submit('devices', 10, { platform: 'MacIntel' });
  await h.render().submit('devices', 10);
  assert.equal(inputs.length, 1); assert.equal(inputs[0].count, 10); assert.equal(inputs[0].device.platform, 'MacIntel');
  create.resolve(batch(inputs[0].batch_id)); await job;
  assert.equal(h.render().batch.id, 'uuid-1'); assert.equal(h.render().submitting, false); h.unmount();
});

test('single-device failures are server state and never stop the rest of the batch from the client', async () => {
  let stops = 0;
  const next = batch('batch-1', { devices: [{ id: '1', status: 'succeeded', device_id: 'd1' }, { id: '2', status: 'failed' }, { id: '3', status: 'running' }] });
  const h = harness({ getDYRegistrationBatches: async () => [batch()], getDYRegistrationBatch: async () => next, stopDYRegistrationBatch: async () => { stops++; } });
  await h.ready(); await h.tick();
  assert.deepEqual(h.render().batch.devices.map(d => d.status), ['succeeded', 'failed', 'running']); assert.equal(stops, 0); h.unmount();
});

test('lost create acknowledgement is recovered by batch ID without resubmitting', async () => {
  let posts = 0; const ids = [];
  const h = harness({ createDYRegistrationBatch: async () => { posts++; throw new Error('timeout'); }, getDYRegistrationBatch: async id => { ids.push(id); return batch(id); } });
  await h.ready(); await h.render().submit('name', 3);
  assert.equal(posts, 1); assert.deepEqual(ids, ['uuid-1']); assert.equal(h.render().batch.id, 'uuid-1');
  assert.equal(h.render().submissionUncertain, false); h.unmount();
});

test('uncertain create retries the exact same batch ID and payload', async () => {
  const inputs = [];
  const h = harness({ createDYRegistrationBatch: async input => { inputs.push(input); if (inputs.length === 1) throw new Error('offline'); return batch(input.batch_id); } });
  await h.ready(); await h.render().submit('name', 3, { platform: 'MacIntel' });
  assert.equal(h.render().submissionUncertain, true);
  await h.render().submit('different', 5); assert.equal(inputs.length, 1);
  await h.render().retrySubmission();
  assert.equal(inputs.length, 2); assert.deepEqual(inputs[1], inputs[0]); assert.equal(h.render().submissionUncertain, false); h.unmount();
});

test('automatic result polling can resolve an uncertain submission without another POST', async () => {
  let posts = 0, reads = 0;
  const h = harness({ createDYRegistrationBatch: async () => { posts++; throw new Error('timeout'); }, getDYRegistrationBatch: async id => ++reads === 1 ? null : batch(id) });
  await h.ready(); await h.render().submit('', 2); assert.equal(h.render().submissionUncertain, true);
  await h.tick(); assert.equal(h.render().submissionUncertain, false); assert.equal(h.render().batch.id, 'uuid-1'); assert.equal(posts, 1); h.unmount();
});

test('definitive validation errors are shown and let the user correct the request', async () => {
  const h = harness({ createDYRegistrationBatch: async () => { throw Object.assign(new Error('HTTP 400'), { isAxiosError: true, response: { status: 400, data: { error: '批次参数错误' } } }); } });
  await h.ready(); await h.render().submit('', 2);
  assert.equal(h.render().submissionUncertain, false); assert.equal(h.render().error, '批次参数错误'); assert.equal(h.render().submitting, false); h.unmount();
});

test('polls are serial, keep previous data on errors and recover automatically', async () => {
  const poll = deferred(); let reads = 0;
  const h = harness({ getDYRegistrationBatches: async () => [batch()], getDYRegistrationBatch: async () => {
    reads++; if (reads === 1) return poll.promise; if (reads === 2) throw new Error('offline'); return batch('batch-1', { status: 'completed' });
  } });
  await h.ready(); await h.tick(); await h.tick(); assert.equal(reads, 1);
  poll.resolve(batch()); await flush(); await h.tick();
  assert.equal(h.render().batch.id, 'batch-1'); assert.equal(h.render().error, 'offline');
  await h.tick(); assert.equal(h.render().tracking, false); assert.equal(h.render().error, ''); h.unmount();
});

test('stop asks the server to skip pending devices and keeps the current registration running', async () => {
  const stop = deferred(), ids = [];
  const initial = batch('batch-1', { devices: [{ id: '1', status: 'running' }, { id: '2', status: 'queued' }] });
  const h = harness({ getDYRegistrationBatches: async () => [initial], stopDYRegistrationBatch: id => { ids.push(id); return stop.promise; } });
  await h.ready(); const job = h.render().stopPending();
  assert.equal(h.render().batch.devices[1].status, 'queued'); await h.render().stopPending(); assert.equal(ids.length, 1);
  stop.resolve({ ...initial, status: 'stopping', devices: [{ id: '1', status: 'running' }, { id: '2', status: 'skipped' }] }); await job;
  assert.deepEqual(h.render().batch.devices.map(d => d.status), ['running', 'skipped']); assert.equal(h.render().tracking, true); h.unmount();
});

test('failed stop does not invent skipped state', async () => {
  const h = harness({ getDYRegistrationBatches: async () => [batch()], stopDYRegistrationBatch: async () => { throw new Error('offline'); } });
  await h.ready(); await h.render().stopPending();
  assert.equal(h.render().batch.status, 'running'); assert.match(h.render().error, /停止结果待确认/); h.unmount();
});

test('selecting history ignores an old in-flight response', async () => {
  const old = deferred(); let calls = 0;
  const h = harness({ getDYRegistrationBatches: async () => [batch('a'), batch('b')], getDYRegistrationBatch: async id => ++calls === 1 ? old.promise : batch(id) });
  await h.ready(); await h.tick();
  const select = h.render().selectBatch('b'); old.resolve(batch('a')); await select;
  assert.equal(h.render().batch.id, 'b'); h.unmount();
});

test('a stale poll cannot roll back a newer stop response', async () => {
  const old = deferred();
  const h = harness({ getDYRegistrationBatches: async () => [batch()], getDYRegistrationBatch: async () => old.promise,
    stopDYRegistrationBatch: async () => batch('batch-1', { status: 'stopped', updated_at: '2026-12-08T00:00:10Z' }) });
  await h.ready(); await h.tick(); await h.render().stopPending(); old.resolve(batch()); await flush();
  assert.equal(h.render().batch.status, 'stopped'); h.unmount();
});

test('unmount stops view polling but never sends a stop or cancels the server batch', async () => {
  const create = deferred(); let stops = 0;
  const h = harness({ createDYRegistrationBatch: () => create.promise, stopDYRegistrationBatch: async () => { stops++; } });
  await h.ready(); const job = h.render().submit('', 10); h.unmount(); const writes = h.writes();
  create.resolve(batch('uuid-1')); await job;
  assert.equal(stops, 0); assert.equal(h.writes(), writes); assert.equal(h.timerCount(), 0);
});

test('batch panel shows persisted device durations and distinguishes missing, pending and running timings', () => {
  const devices = [
    { id: 'success', status: 'succeeded', device_id: '13', elapsed_ms: 12300 },
    { id: 'failure', status: 'failed', detail: 'dependency_unavailable', elapsed_ms: 250 },
    { id: 'unknown', status: 'unknown', elapsed_ms: 0 },
    { id: 'running', status: 'running', progress: { status: 'running', stage: 'proxy.acquire', attempt: 1, max_attempts: 6, step: 1, total_steps: 7, elapsed_ms: 1500 } },
    { id: 'old', status: 'succeeded', device_id: '14' },
    { id: 'queued', status: 'queued' },
    { id: 'skipped', status: 'skipped' },
  ];
  const html = panelHTML(batch('timed', { devices }));
  assert.match(html, /耗时 12\.3 秒/);
  assert.match(html, /耗时 0\.3 秒/);
  assert.match(html, /耗时 0\.0 秒/);
  assert.match(html, /已用 1\.5 秒/);
  assert.equal((html.match(/耗时未记录/g) || []).length, 1);
  assert.match(html, /库存 ID 13/);
  assert.match(html, /依赖服务不可用/);
});

test('registration quantities have no 100-device cap and are sent as a single bounded batch request', async () => {
  for (const count of [101, 10000, 1000000000, Number.MAX_SAFE_INTEGER]) {
    const inputs = [];
    const h = harness({ createDYRegistrationBatch: async input => { inputs.push(input); return batch(input.batch_id, { total: input.count, devices: [] }); } });
    await h.ready(); await h.render().submit('', count);
    assert.equal(inputs.length, 1); assert.equal(inputs[0].count, count);
    assert.equal(batchView.batchTotal(h.render().batch), count); assert.equal(h.render().batch.devices.length, 0); h.unmount();
  }
  for (const count of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    let posts = 0;
    const h = harness({ createDYRegistrationBatch: async () => { posts++; } });
    await h.ready(); await h.render().submit('', count);
    assert.equal(posts, 0); assert.match(h.render().error, /正整数/); h.unmount();
  }
});

test('latest details preserve absolute sequence numbers and legacy totals without future queued rows', () => {
  const devices = Array.from({ length: 220 }, (_, i) => ({ id: `row-${i + 1}`, status: i < 210 ? 'succeeded' : 'queued' }));
  const legacy = batch('legacy', { devices });
  const before = JSON.stringify(legacy);
  const rows = batchView.recentBatchDevices(legacy);
  assert.equal(rows.length, 100); assert.equal(rows[0].index, 210); assert.equal(rows.at(-1).index, 111);
  assert.equal(batchView.batchTotal(legacy), 220); assert.equal(batchView.batchCounts(legacy).succeeded, 210); assert.equal(batchView.batchCounts(legacy).queued, 10);
  assert.equal(JSON.stringify(legacy), before);
  assert.equal(batchView.maxBatchNameBytes(100), 120);
  assert.equal(batchView.maxBatchNameBytes(Number.MAX_SAFE_INTEGER), 111);
});

test('batch panel uses whole-batch counters and only renders the latest 100 devices in descending order', () => {
  const devices = Array.from({ length: 120 }, (_, i) => ({ id: `row-${i + 381}`, index: i + 381, status: i === 119 ? 'running' : 'succeeded', device_id: String(i + 381) }));
  const value = batch('large', { name: '', total: 1000, counts: { queued: 500, running: 1, succeeded: 450, failed: 49, skipped: 0, unknown: 0 }, devices });
  const html = panelHTML(value);
  assert.equal((html.match(/<li(?:\s|>)/g) || []).length, 100);
  assert.match(html, /499 \/ 1000/); assert.match(html, /已入库 450 台/); assert.match(html, /失败 49 台/); assert.match(html, /排队 500 台/);
  assert.match(html, /停止后续设备/); assert.match(html, /仅展示最新 100 条/);
  assert.ok(html.indexOf('第 500 台设备') < html.indexOf('第 499 台设备'));
  assert.match(html, /第 401 台设备/); assert.doesNotMatch(html, /第 400 台设备/);
});

test('a newly queued million-device batch renders totals and stop control without materializing devices', () => {
  const value = batch('queued-million', { status: 'queued', total: 1000000, counts: { queued: 1000000, running: 0, succeeded: 0, failed: 0, skipped: 0, unknown: 0 }, devices: [] });
  const html = panelHTML(value);
  assert.match(html, /0 \/ 1000000/); assert.match(html, /排队 1000000 台/); assert.match(html, /停止后续设备/);
  assert.equal((html.match(/<li(?:\s|>)/g) || []).length, 0);
});

test('initial list query errors retry and missing batches remain visible as an explicit error', async () => {
  let lists = 0;
  const h = harness({ getDYRegistrationBatches: async () => { if (++lists === 1) throw new Error('offline'); return [batch()]; } });
  await h.ready(); assert.equal(h.render().error, 'offline');
  await h.tick(); assert.equal(h.render().batch.id, 'batch-1');
  await h.tick(); assert.match(h.render().error, /批次记录已过期/); h.unmount();
});
