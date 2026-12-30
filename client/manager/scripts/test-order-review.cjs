const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function compile(file, dependencies, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/app/(console)/order", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", ...Object.keys(globals), outputText)(
    id => dependencies[id], mod, mod.exports, ...Object.values(globals),
  );
  return mod.exports;
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const review = (status, values = {}) => ({ orderId: "36", status, ...values });

function open(...responses) {
  const calls = [], updates = [], errors = [];
  const timers = new Set();
  async function request(method, url, params) {
    calls.push([method, url, params]);
    const data = await responses.shift();
    if (data instanceof Error) throw data;
    return { data: { data } };
  }
  const api = compile("api/order.api.ts", {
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
  const { watchOrderReview } = compile("hooks/watchOrderReview.ts", {
    "../api/order.api": api, "@/components/review/watchReview": watcher,
  });
  const session = watchOrderReview(36, row => updates.push(row), message => errors.push(message));
  async function tick() {
    const tasks = [...timers];
    timers.clear();
    tasks.forEach(fn => fn());
    await flush();
  }
  return { calls, timers, updates, errors, ...session, tick };
}

test("opening and cancelling an unstarted order only reads the review", async () => {
  const view = open(review("NOT_STARTED"));
  await view.start(); // still checking whether the order already has a review
  await flush();
  assert.deepEqual(view.updates, [review("NOT_STARTED")]);
  assert.equal(view.timers.size, 0);
  view.close();
  await view.start();
  await view.tick();
  assert.deepEqual(view.calls, [["GET", "/barry/order-review", { orderId: 36 }]]);
});

test("explicit confirmation starts once even on double click, then polls serially until done", async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const done = review("COMPLETED", { total: 6, processed: 6, passed: 3, rejected: 2, inconclusive: 1 });
  const view = open(review("NOT_STARTED"), review("QUEUED"), pending, done);
  await flush();
  const query = ["GET", "/barry/order-review", { orderId: 36 }];
  const start = ["POST", "/barry/order-review/start", { orderId: 36 }];
  assert.deepEqual(view.calls, [query]);
  await Promise.all([view.start(), view.start()]);
  assert.deepEqual(view.calls, [query, start]);
  await view.tick();
  await view.tick();
  assert.deepEqual(view.calls, [query, start, query]);
  resolve(review("RUNNING", { processed: 1 }));
  await flush();
  await view.tick();
  assert.deepEqual(view.calls, [query, start, query, query]);
  assert.deepEqual(view.updates.map(row => row.status), ["NOT_STARTED", "QUEUED", "RUNNING", "COMPLETED"]);
  assert.deepEqual(view.updates.at(-1), done);
  assert.deepEqual(view.errors, []);
  assert.equal(view.timers.size, 0);
});

test("reopening a review only queries it, including failed reviews", async () => {
  for (const state of ["QUEUED", "RUNNING", "COMPLETED", "FAILED"]) {
    const view = open(review(state));
    await flush();
    await view.start();
    assert.equal(view.calls.length, 1);
    assert.equal(view.updates[0].status, state);
    assert.equal(view.timers.size, ["QUEUED", "RUNNING"].includes(state) ? 1 : 0);
    view.close();
    assert.equal(view.timers.size, 0);
  }
});

test("lost submission response is recovered by a query without a second POST", async () => {
  const view = open(review("NOT_STARTED"), new Error("timeout"), review("COMPLETED"));
  await flush();
  await view.start();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "POST", "GET"]);
  assert.equal(view.updates.at(-1).status, "COMPLETED");
  assert.deepEqual(view.errors, []);
});

test("a closed view ignores late responses without starting or scheduling work", async () => {
  const view = open(review("NOT_STARTED"));
  view.close();
  await flush();
  assert.equal(view.calls.length, 1);
  assert.deepEqual(view.updates, []);
  assert.deepEqual(view.errors, []);
  assert.equal(view.timers.size, 0);
});

test("a mismatched order cannot start or display a review", async () => {
  const view = open(review("NOT_STARTED", { orderId: "37" }));
  await flush();
  await view.start();
  assert.equal(view.calls.length, 1);
  assert.equal(view.errors.length, 1);
  assert.deepEqual(view.updates, []);
});

test("a failed poll keeps the most recent progress and stops until the user retries", async () => {
  const progress = review("RUNNING", { processed: 2 });
  const view = open(progress, new Error("offline"));
  await flush();
  await view.tick();
  assert.deepEqual(view.updates, [progress]);
  assert.deepEqual(view.errors, ["offline"]);
  assert.equal(view.timers.size, 0);
});

test("a rejected submission preserves its reason when the follow-up query finds no review", async () => {
  const view = open(review("NOT_STARTED"), new Error("无权发起复审"), review("NOT_STARTED"), review("NOT_STARTED"));
  await flush();
  await view.start();
  assert.deepEqual(view.errors, ["无权发起复审"]);
  await view.refresh();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "POST", "GET", "GET"]);
  assert.deepEqual(view.updates, [review("NOT_STARTED"), review("NOT_STARTED")]);
  assert.equal(view.timers.size, 0);
});

test("retrying a failed first query never submits the order", async () => {
  const view = open(new Error("offline"), review("NOT_STARTED"));
  await flush();
  await view.start();
  await view.refresh();
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET"]);
  assert.deepEqual(view.updates, [review("NOT_STARTED")]);
});

test("a missing record during polling cannot reopen confirmation for an active review", async () => {
  const view = open(review("RUNNING"), review("NOT_STARTED"));
  await flush();
  await view.tick();
  await view.start();
  assert.deepEqual(view.updates, [review("RUNNING")]);
  assert.equal(view.errors.length, 1);
  assert.deepEqual(view.calls.map(([method]) => method), ["GET", "GET"]);
});

test("a late poll cannot overwrite the next order view", async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const progress = review("RUNNING", { processed: 1 });
  const view = open(progress, pending);
  await flush();
  await view.tick();
  view.close();
  resolve(review("RUNNING", { processed: 2 }));
  await flush();
  assert.deepEqual(view.updates, [progress]);
  assert.deepEqual(view.errors, []);
  assert.equal(view.timers.size, 0);
});

function reviewPages(responses) {
  const calls = [];
  const { fetchOrderReviewUsers, fetchOrderReviewDetails } = compile("api/order.api.ts", {
    "@/utils/axios": {
      instance: {
        get: async (path, options) => {
          calls.push([path, options.params, options.signal]);
          return { data: { data: responses.shift() } };
        },
      },
      unwrapApiResponse: response => response.data,
    },
  });
  return { calls, fetchOrderReviewUsers, fetchOrderReviewDetails };
}

test("review breakdown requests preserve page, UID strings and result filters without starting reviews", async () => {
  const params = { orderId: "36", page: 2, pageSize: 10 };
  const userId = "9007199254740993";
  const page = { ...params, records: [{ userId, username: "测试用户" }], total: 11 };
  const detail = { ...params, userId, records: [{ recordId: "91", uid: "000023", result: "REJECTED", reason: "未命中" }] };
  const api = reviewPages([page, detail]);
  const { signal } = new AbortController();
  assert.equal(await api.fetchOrderReviewUsers(params, signal), page);
  const query = { ...params, userId, result: "REJECTED" };
  assert.equal(await api.fetchOrderReviewDetails(query, signal), detail);
  assert.deepEqual(api.calls, [
    ["/barry/order-review/users", params, signal],
    ["/barry/order-review/details", query, signal],
  ]);
});

test("review breakdown rejects mismatched orders and users and preserves the unknown-user group", async () => {
  const params = { orderId: "36", page: 1, pageSize: 10 };
  const unknown = { ...params, userId: "0", records: [] };
  const api = reviewPages([{ ...params, orderId: "37" }, unknown, unknown]);
  const { signal } = new AbortController();
  await assert.rejects(api.fetchOrderReviewUsers(params, signal), /不匹配/);
  await assert.rejects(api.fetchOrderReviewDetails({ ...params, userId: "12" }, signal), /不匹配/);
  assert.equal(await api.fetchOrderReviewDetails({ ...params, userId: "0" }, signal), unknown);
});

function summaryCells(user) {
  let selection;
  const { OrderReviewBreakdown } = compile("components/OrderReviewBreakdown.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react": {
      useCallback: fn => fn,
      useState: initial => [initial, value => { selection = value; }],
    },
    "@/components/review/ReviewTable": compile("../../../components/review/ReviewTable.tsx", {
      "react/jsx-runtime": require("react/jsx-runtime"), react: require("react"), antd: require("antd"),
    }),
    "@ant-design/icons": require("@ant-design/icons"),
    "antd": require("antd"),
  });
  const tree = OrderReviewBreakdown({ review: review("RUNNING") });
  const { columns } = tree.props.children.find(child => child.props.columns).props;
  function cell(name, row = user) {
    const column = columns.find(col => (col.dataIndex ?? col.key) === name);
    return column.render(row[name], row);
  }
  return { cell, click(name) { cell(name).props.onClick(); return selection; } };
}

test("review pass rate uses only decided records and distinguishes no decisions from zero passes", () => {
  const { cell } = summaryCells();
  const rate = (passed, rejected) => cell("passRate", {
    passed, rejected, inconclusive: 2, processed: passed + rejected + 2, total: 40,
  }).props.children;
  assert.equal(rate(19, 12), "61.29%");
  assert.equal(rate(0, 2), "0.00%");
  assert.equal(rate(2, 0), "100.00%");
  assert.equal(rate(0, 0), "—");
});

test("nonzero counts open only the corresponding UIDs and the user link opens all results", () => {
  const user = { userId: "211", username: "测试用户", passed: 19, rejected: 12 };
  const { cell, click } = summaryCells(user);
  assert.deepEqual(click("passed"), { user, initialResult: "PASSED" });
  assert.deepEqual(click("rejected"), { user, initialResult: "REJECTED" });
  assert.deepEqual(click("username"), { user });
  assert.equal(cell("passed", { ...user, passed: 0 }), 0);
  assert.equal(cell("rejected", { ...user, rejected: 0 }), 0);
});
