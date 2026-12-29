const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const source = readFileSync(join(__dirname, "../src/app/(console)/integration/dy-ip/endpoint-stats.ts"), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const stats = {};
new Function("exports", outputText)(stats);
const { endpointRows, failureRows, percent } = stats;

test("Web and fallback share one route, leaving the direct API and raw data separate", () => {
  const endpoints = {
    "/dy/video/getByApi": { requests: 4, success: 4, failures: {} },
    "/dy/video/get": { requests: 10, success: 2, failures: { EMPTY_BODY: 5, DELETE: 1, upstream_timeout: 2 } },
    "/dy/video/get#api": { requests: 5, success: 2, failures: { EMPTY_BODY: 1, UPSTREAM_ERROR: 2 } },
  };
  const [video, api] = endpointRows(endpoints);
  assert.equal(video.path, "/dy/video/get");
  assert.equal(video.requests, 15);
  assert.equal(video.success, 4);
  assert.equal(video.errors, 8);
  assert.equal(percent(video.success, video.requests), "26.67%");
  assert.equal(endpoints["/dy/video/get"].failures.EMPTY_BODY, 5);
  assert.equal(api.path, "/dy/video/getByApi");
  assert.deepEqual(failureRows(api), []);
  const reasons = failureRows(video);
  assert.deepEqual(reasons.map(r => r.count), [6, 2, 2, 1]);
  assert.equal(reasons.reduce((n, r) => n + r.count, 0), video.requests - video.success);
  assert.equal(reasons.find(r => r.code === "upstream_timeout").type, "请求失败");
  assert.equal(reasons.find(r => r.code === "DELETE").type, "业务状态");
  assert.equal(reasons.find(r => r.code === "UPSTREAM_ERROR").type, "响应异常");
});

test("old summaries have no breakdown and a fallback-only day exposes the public path", () => {
  assert.deepEqual(endpointRows(undefined), []);
  assert.equal(percent(0, 0), "—");
  const [row] = endpointRows({ "/dy/video/get#api": { requests: 1, success: 0, failures: { HTTP_5XX: 1 } } });
  assert.equal(row.path, "/dy/video/get");
  assert.equal(row.errors, 0);
  assert.equal(percent(row.success, row.requests), "0.00%");
});
