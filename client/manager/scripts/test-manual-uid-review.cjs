const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");
const axios = require("axios");

function compile(file, dependencies, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/app/(console)/manual", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(globals), outputText)(
    id => dependencies[id], mod, mod.exports, ...Object.values(globals),
  );
  return mod.exports;
}

const key = { userId: "201", uid: "000123", date: "2026-12-28" };
const summary = status => ({ ...key, status });
const flush = () => new Promise(resolve => setImmediate(resolve));
const timeout = () => new axios.AxiosError("timeout", "ECONNABORTED");

test("review elapsed time resumes at the server value and catches up after a suspended tab", () => {
  let now = 700;
  let pending;
  const { watchReviewElapsed, formatReviewElapsed } = compile("order-details/reviewElapsed.ts", {}, {
    performance: { now: () => now },
    setTimeout: (run, delay) => (pending = { run, delay }),
    clearTimeout: timer => { assert.equal(timer, pending); pending = undefined; },
  });
  const values = [];
  const stop = watchReviewElapsed(59800, elapsed => values.push(formatReviewElapsed(elapsed)));
  assert.equal(pending.delay, 200);
  now += 200;
  pending.run();
  assert.equal(pending.delay, 1000);
  now += 3_602_250;
  pending.run();
  assert.equal(pending.delay, 750);
  assert.deepEqual(values, ["00:00:59", "00:01:00", "01:01:02"]);
  stop();
  assert.equal(pending, undefined);
  assert.equal(formatReviewElapsed(0), "00:00:00");
  assert.equal(formatReviewElapsed(90_061_999), "25:01:01");
});

test("polling returns server elapsed time even when no tasks have been judged, then freezes on completion or failure", async () => {
  for (const terminal of ["COMPLETED", "FAILED"]) {
    const view = setup(
      { ...summary("QUEUED"), total: 0, elapsedMillis: 0 },
      { ...summary("RUNNING"), total: 724, processed: 0, elapsedMillis: 62300 },
      timeout(),
      { ...summary(terminal), total: 724, elapsedMillis: 75400 },
    );
    const elapsed = [];
    const session = view.open(review => elapsed.push(review.elapsedMillis));
    await flush();
    await view.tick();
    await view.tick();
    assert.deepEqual(elapsed, [0, 62300]);
    await view.tick();
    assert.deepEqual(elapsed, [0, 62300, 75400]);
    assert.equal(view.timers.size, 0);
    session.close();
  }
});

function setup(...responses) {
  const calls = [], updates = [], errors = [];
  const timers = new Set();
  const request = async (method, url, data) => {
    calls.push([method, url, data]);
    const next = await responses.shift();
    if (next instanceof Error) throw next;
    return { data: { data: next } };
  };
  const api = compile("api/uid-review.api.ts", {
    axios,
    "@/utils/axios": {
      instance: {
        get: (url, options) => request("GET", url, options.params),
        post: (url, body) => request("POST", url, body),
      },
      unwrapApiResponse: response => response.data,
    },
  });
  const watcher = compile("../../../components/review/watchReview.ts", {}, {
    setTimeout: fn => { timers.add(fn); return fn; },
    clearTimeout: fn => timers.delete(fn),
  });
  const { watchUidReview } = compile("order-details/watchUidReview.ts", {
    "../api/uid-review.api": api, "@/components/review/watchReview": watcher,
  });
  const open = (onUpdate = data => updates.push(data.status)) => watchUidReview(key, onUpdate, message => errors.push(message));
  const tick = async () => {
    const tasks = [...timers];
    timers.clear();
    tasks.forEach(fn => fn());
    await flush();
  };
  return { open, api, calls, timers, updates, errors, tick };
}

test("opening only checks the selected day and UID, explicit double clicks create one review", async () => {
  const view = setup(...["NOT_STARTED", "QUEUED", "RUNNING", "COMPLETED"].map(summary));
  const session = view.open();
  await flush();
  assert.deepEqual(view.calls, [["GET", "/barry/manual-uid-review", key]]);
  assert.equal(view.timers.size, 0);
  await Promise.all([session.start(), session.start()]);
  assert.deepEqual(view.calls[1], ["POST", "/barry/manual-uid-review/start", key]);
  assert.equal(view.calls.length, 2);
  await view.tick();
  await view.tick();
  await session.start();
  assert.deepEqual(view.updates, ["NOT_STARTED", "QUEUED", "RUNNING", "COMPLETED"]);
  assert.equal(view.calls.length, 4);
  assert.equal(view.timers.size, 0);
  session.close();
});

test("queued and preparing reviews poll without details until the worker has a snapshot", async () => {
  const view = setup(
    summary("NOT_STARTED"), { ...summary("QUEUED"), total: 0 }, { ...summary("RUNNING"), total: 0 },
    { ...summary("RUNNING"), total: 12 }, { ...summary("COMPLETED"), total: 12 },
  );
  const session = view.open();
  await flush();
  await session.start();
  for (let i = 0; i < 3; i++) {
    assert.equal(view.timers.size, 1);
    await view.tick();
  }
  assert.deepEqual(view.updates, ["NOT_STARTED", "QUEUED", "RUNNING", "RUNNING", "COMPLETED"]);
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "POST", "GET", "GET", "GET"]);
  assert.equal(view.timers.size, 0);
  assert.deepEqual(view.errors, []);
  session.close();
});

test("an empty snapshot releases the day only for a new explicit confirmation", async () => {
  const empty = { ...summary("NOT_STARTED"), total: 0, message: "该日没有已提交的任务" };
  const view = setup(summary("QUEUED"), empty, summary("QUEUED"));
  const session = view.open();
  await flush();
  await view.tick();
  await view.tick();
  assert.deepEqual(view.updates, ["QUEUED", "NOT_STARTED"]);
  assert.equal(view.timers.size, 0);
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET"]);
  await session.start();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET", "POST"]);
  assert.deepEqual(view.errors, []);
  session.close();
});

test("a failed snapshot or missing review without a reason cannot re-enable submission", async () => {
  for (const [state, message] of [["FAILED", "快照生成失败"], ["NOT_STARTED", ""]]) {
    const view = setup(summary("RUNNING"), { ...summary(state), total: 0, message });
    const session = view.open();
    await flush();
    await view.tick();
    await session.start();
    assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET"]);
    assert.equal(view.timers.size, 0);
    assert.equal(view.errors.length, state === "FAILED" ? 0 : 1);
    session.close();
  }
});

test("reopening a started or failed review never calls POST", async () => {
  for (const status of ["QUEUED", "RUNNING", "COMPLETED", "FAILED"]) {
    const view = setup(summary(status));
    const session = view.open();
    await flush();
    await session.start();
    assert.equal(view.calls.length, 1);
    assert.equal(view.timers.size, ["QUEUED", "RUNNING"].includes(status) ? 1 : 0);
    session.close();
    assert.equal(view.timers.size, 0);
  }
});

test("lost submit acknowledgements are recovered by GET only", async () => {
  const view = setup(summary("NOT_STARTED"), new Error("timeout"), summary("RUNNING"));
  const session = view.open();
  await flush();
  await session.start();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "POST", "GET"]);
  assert.deepEqual(view.updates, ["NOT_STARTED", "RUNNING"]);
  assert.deepEqual(view.errors, []);
  session.close();
});

test("refresh after a failed GET only reads the current review", async () => {
  const view = setup(new Error("offline"), summary("NOT_STARTED"));
  const session = view.open();
  await flush();
  await session.start();
  await session.refresh();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET"]);
  assert.deepEqual(view.errors, ["offline"]);
  assert.deepEqual(view.updates, ["NOT_STARTED"]);
  session.close();
});

test("capture messages advance before any task finishes and survive transient query failures", async () => {
  const first = { ...summary("RUNNING"), total: 724, processed: 0, message: "已采集 128 个视频，已读取 8 页。" };
  const next = { ...first, message: "已采集 160 个视频，已读取 10 页。" };
  const done = { ...next, status: "COMPLETED", processed: 724, message: "当天喜欢视频共 160 个。" };
  const view = setup(first, timeout(), next, done);
  const snapshots = [];
  const session = view.open(data => snapshots.push(data));
  await flush();
  await view.tick();
  assert.deepEqual(snapshots, [first]);
  assert.match(view.errors[0], /自动重试/);
  assert.equal(view.timers.size, 1);
  await view.tick();
  await view.tick();
  assert.deepEqual(snapshots, [first, next, done]);
  assert.equal(view.timers.size, 0);
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET", "GET", "GET"]);
  session.close();
});

test("manual refresh replaces a scheduled retry and cannot overlap a pending request or resubmit", async () => {
  let resolve;
  const view = setup(summary("NOT_STARTED"), summary("QUEUED"), timeout(), new Promise(done => { resolve = done; }));
  const session = view.open();
  await flush();
  await session.start();
  await view.tick();
  const refresh = session.refresh();
  await Promise.all([session.refresh(), session.start(), view.tick()]);
  assert.equal(view.timers.size, 0);
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "POST", "GET", "GET"]);
  session.close();
  resolve(timeout());
  await refresh;
  assert.equal(view.errors.length, 1);
  assert.equal(view.timers.size, 0);
});

test("authorization errors and a mismatched UID stop polling even when running", async () => {
  const forbidden = new axios.AxiosError("forbidden", "ERR_BAD_REQUEST", undefined, undefined, { status: 403 });
  for (const error of [forbidden, { ...summary("RUNNING"), uid: "other" }]) {
    const view = setup(summary("RUNNING"), error);
    const session = view.open();
    await flush();
    await view.tick();
    assert.equal(view.timers.size, 0);
    assert.equal(view.errors.length, 1);
    assert.deepEqual(view.updates, ["RUNNING"]);
    session.close();
  }
});

test("switching date or UID drops late polls without issuing more requests", async () => {
  let resolve;
  const view = setup(summary("RUNNING"), new Promise(done => { resolve = done; }));
  const session = view.open();
  await flush();
  await view.tick();
  await view.tick();
  session.close();
  resolve(summary("COMPLETED"));
  await flush();
  assert.deepEqual(view.updates, ["RUNNING"]);
  assert.equal(view.calls.length, 2);
  assert.equal(view.timers.size, 0);
});

test("summary and detail calls reject a different user, UID or date", async () => {
  for (const mismatch of [{ userId: "202" }, { uid: "123" }, { date: "2026-12-27" }]) {
    const wrong = { ...summary("COMPLETED"), ...mismatch };
    const view = setup(wrong, wrong);
    const session = view.open();
    await flush();
    assert.deepEqual(view.updates, []);
    assert.match(view.errors[0], /不匹配/);
    const params = { ...key, page: 1, pageSize: 10 };
    await assert.rejects(view.api.fetchUidReviewDetails(params, new AbortController().signal), /不匹配/);
    session.close();
  }
});

test("task details send the selected result and page without changing UID formatting", async () => {
  const page = { ...key, records: [{ recordId: "101", result: "REJECTED" }] };
  const view = setup(page);
  const params = { ...key, result: "REJECTED", page: 2, pageSize: 10 };
  assert.equal(await view.api.fetchUidReviewDetails(params, new AbortController().signal), page);
  assert.deepEqual(view.calls, [["GET", "/barry/manual-uid-review/details", params]]);
});

function listSession(records, ...responses) {
  const { api, calls } = setup(...responses);
  const updates = [], errors = [], timers = new Set();
  const { watchUidReviewList } = compile("order-details/watchUidReviewList.ts", { "../api/uid-review.api": api }, {
    setTimeout: fn => { timers.add(fn); return fn; },
    clearTimeout: fn => timers.delete(fn),
  });
  const close = watchUidReviewList(
    { records, startDate: "2026-12-25", endDate: key.date },
    rows => updates.push(rows), message => errors.push(message),
  );
  const tick = async () => {
    const tasks = [...timers];
    timers.clear();
    tasks.forEach(fn => fn());
    await flush();
  };
  return { close, calls, updates, errors, timers, tick };
}

test("the page batches exact user and UID pairs, sorts days, then refreshes only active rows", async () => {
  const active = { ...summary("RUNNING"), processed: 1 };
  const older = { ...summary("COMPLETED"), date: "2026-12-25" };
  const other = { ...summary("COMPLETED"), userId: "202" };
  const records = [201, 202, 201].map(userId => ({ userId, uid: key.uid }));
  records.push({ userId: 201, uid: "" }, { userId: 0, uid: "123" }, { userId: 201, uid: "123" });
  const view = listSession(records, [older, other, active], [older, summary("COMPLETED")]);
  await flush();
  const scope = { startDate: older.date, endDate: key.date };
  const pair = { userId: "201", uid: key.uid };
  assert.deepEqual(view.calls, [["POST", "/barry/manual-uid-review", {
    ...scope, targets: [pair, { ...pair, userId: "202" }, { ...pair, uid: "123" }],
  }]]);
  assert.deepEqual(view.updates[0].get("201:000123"), [active, older]);
  assert.deepEqual(view.updates[0].get("201:123"), []);
  await view.tick();
  assert.deepEqual(view.calls[1], ["POST", "/barry/manual-uid-review", { ...scope, targets: [pair] }]);
  assert.deepEqual(view.updates[1].get("202:000123"), [other]);
  assert.equal(view.updates[1].get("201:000123")[0].status, "COMPLETED");
  assert.equal(view.timers.size, 0);
  assert.deepEqual(view.errors, []);
  view.close();
});

test("queued list rows keep polling until empty snapshots release the review", async () => {
  const queued = { ...summary("QUEUED"), total: 0 };
  const preparing = { ...queued, status: "RUNNING" };
  const view = listSession([{ userId: 201, uid: key.uid }], [queued], [preparing], []);
  await flush();
  await view.tick();
  await view.tick();
  assert.deepEqual(view.updates.map(rows => rows.get("201:000123")), [[queued], [preparing], []]);
  assert.equal(view.timers.size, 0);
  view.close();
});

test("an active list refresh recovers after a gateway timeout and stops on completion", async () => {
  const error = new axios.AxiosError("gateway", "ERR_BAD_RESPONSE", undefined, undefined, { status: 504 });
  const view = listSession([{ userId: 201, uid: key.uid }], [summary("RUNNING")], error, [summary("COMPLETED")]);
  await flush();
  await view.tick();
  assert.match(view.errors[0], /自动重试/);
  await view.tick();
  assert.deepEqual(view.updates.map(rows => rows.get("201:000123")[0].status), ["RUNNING", "COMPLETED"]);
  assert.equal(view.timers.size, 0);
  view.close();
});

test("leaving a page cancels late batch results and a mismatched date cannot populate the list", async () => {
  const records = [{ userId: 201, uid: key.uid }];
  let resolve;
  const closed = listSession(records, new Promise(done => { resolve = done; }));
  closed.close();
  resolve([summary("QUEUED")]);
  await flush();
  assert.equal(closed.updates.length, 0);
  assert.equal(closed.timers.size, 0);
  for (const wrong of [{ date: "2026-12-24" }, { uid: "123" }, { userId: "202" }]) {
    const view = listSession(records, [{ ...summary("COMPLETED"), ...wrong }]);
    await flush();
    assert.equal(view.updates.length, 0);
    assert.match(view.errors[0], /不匹配/);
    view.close();
  }
  const empty = listSession([]);
  assert.equal(empty.calls.length, 0);
  empty.close();
});
