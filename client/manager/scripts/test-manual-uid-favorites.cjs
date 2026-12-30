const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");
const XLSX = require("xlsx");

function compile(file, dependencies = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/app/(console)/manual", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(id => dependencies[id], mod, mod.exports);
  return mod.exports;
}

const key = { userId: "10001", uid: "000012345", date: "2026-12-28" };
const review = { ...key, status: "COMPLETED", passed: 88, rejected: 10, inconclusive: 3, processed: 101, total: 101, message: "" };
const tasks = Array.from({ length: 101 }, (_, i) => ({
  recordId: String(9007199254740993n + BigInt(i)), videoId: i === 100 ? "" : String(7300000000000000001n + BigInt(i)),
  categoryName: "=TEST()", submitTime: "2026-12-28 08:00:00", originalStatus: "CHECKED",
  result: i < 88 ? "PASSED" : i < 98 ? "REJECTED" : "INCONCLUSIVE", reason: i < 88 ? "" : "+1+1",
}));
const videos = Array.from({ length: 203 }, (_, i) => ({
  videoId: i < 88 ? tasks[i].videoId : String(7400000000000000001n + BigInt(i)),
  scope: i < 88 ? "INTERNAL" : "EXTERNAL",
}));
const labels = compile("order-details/reviewLabels.ts");
const table = compile("../../../components/review/ReviewTable.tsx");
function setup({ status = "COMPLETED", message = "", overrides, captured = videos } = {}) {
  const calls = [];
  let workbook;
  const api = compile("api/uid-review.api.ts", {
    "@/utils/axios": {
      instance: { get: async (url, { params }) => {
        calls.push({ url, params });
        const { page, pageSize, scope } = params;
        const likes = url.endsWith("/favorites");
        const all = likes ? captured.filter(item => !scope || item.scope === scope) : tasks;
        const data = { ...key, page, pageSize, total: all.length, records: all.slice((page - 1) * pageSize, page * pageSize) };
        if (likes) Object.assign(data, {
          status, message, internal: captured.filter(row => row.scope === "INTERNAL").length,
          external: captured.filter(row => row.scope === "EXTERNAL").length,
        });
        overrides?.(data, likes);
        return { data: { data } };
      } },
      unwrapApiResponse: response => response.data,
    },
  });
  const { exportUidReview } = compile("order-details/exportUidReview.ts", {
    "../api/uid-review.api": api,
    "./reviewLabels": labels,
    "@/components/review/ReviewTable": table,
    "../../order/api/order.api": { ORDER_MANUAL_STATUS_LABELS: { CHECKED: "审核成功" } },
    xlsx: {
      ...XLSX,
      writeFile(book) {
        const bytes = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
        workbook = XLSX.read(bytes, { type: "buffer" });
      },
    },
  });
  const download = (row = review, signal = new AbortController().signal) => exportUidReview(row, "@operator", signal);
  const stats = () => Object.fromEntries(XLSX.utils.sheet_to_json(workbook.Sheets["复审统计"], { header: 1 }));
  return { api, calls, download, book: () => workbook, stats };
}

test("scope filters keep global totals and reject responses for another day or page", async () => {
  const view = setup();
  const params = { ...key, scope: "EXTERNAL", page: 2, pageSize: 10 };
  const { signal } = new AbortController();
  const data = await view.api.fetchUidReviewFavorites(params, signal);
  assert.deepEqual(view.calls, [{ url: "/barry/manual-uid-review/favorites", params }]);
  assert.equal(data.total, 115);
  assert.equal(data.internal, 88);
  assert.equal(data.records.length, 10);
  assert.ok(data.records.every(row => row.scope === "EXTERNAL"));
  for (const mismatch of [{ uid: "12345" }, { userId: "1" }, { date: "2026-12-27" }, { page: 3 }]) {
    const wrong = setup({ overrides: row => Object.assign(row, mismatch) });
    await assert.rejects(wrong.api.fetchUidReviewFavorites(params, signal), /不匹配/);
  }
});

test("export reads all task and video pages with no UI filters, preserving IDs and formula-like text", async () => {
  const view = setup();
  await view.download({ ...review, result: "REJECTED", scope: "EXTERNAL" });
  assert.deepEqual(view.calls.map(call => call.params), [1, 2, 1, 2, 3].map(page => ({ ...key, page, pageSize: 100 })));
  const book = view.book();
  assert.deepEqual(book.SheetNames, ["复审统计", "任务明细", "喜欢视频"]);
  const stats = view.stats();
  assert.equal(stats["UID"], key.uid);
  assert.equal(stats["做单用户"], "@operator");
  assert.equal(stats["已采集喜欢视频数"], 203);
  assert.equal(stats["平台内占比"], "43.35%");
  assert.equal(stats["平台外占比"], "56.65%");
  assert.equal(stats["复审通过率"], "89.80%");
  const sheet = book.Sheets["任务明细"];
  assert.equal(sheet.A2.t, "s");
  assert.equal(sheet.A2.v, tasks[0].recordId);
  assert.equal(sheet.B2.v, tasks[0].videoId);
  assert.equal(sheet.B102.v, "—");
  assert.equal(sheet.C2.v, "=TEST()");
  assert.equal(sheet.G102.v, "+1+1");
  assert.equal(book.Sheets["喜欢视频"].A204.v, videos[202].videoId);
  for (const tab of Object.values(book.Sheets)) {
    for (const cell of Object.values(tab)) assert.equal(cell.f, undefined);
  }
});

test("partial, failed and legacy captures are explicit in the workbook", async () => {
  for (const [status, label] of [["PARTIAL", "部分采集"], ["FAILED", "采集失败"], ["NOT_CAPTURED", "未采集"]]) {
    const view = setup({ status, captured: status === "PARTIAL" ? videos.slice(0, 2) : [] });
    await view.download({ ...review, status: "FAILED", message: "复审中断" });
    const stats = view.stats();
    assert.equal(stats["复审状态"], "复审失败");
    assert.equal(stats["喜欢列表采集状态"], label);
    assert.ok(stats["采集说明"]);
    if (status !== "PARTIAL") assert.equal(stats["平台内占比"], "—");
  }
});

test("never exports an active review, cancelled request or incomplete page", async () => {
  const view = setup();
  await assert.rejects(view.download({ ...review, status: "RUNNING" }), /复审结束/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(view.download(review, controller.signal), { name: "AbortError" });
  assert.equal(view.calls.length, 0);
  const broken = setup({ overrides: (data, likes) => { if (likes && data.page === 2) data.records.pop(); } });
  await assert.rejects(broken.download(), /不完整/);
  assert.equal(broken.book(), undefined);
});
