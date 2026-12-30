const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function loadStats(name) {
  if (name === "react/jsx-runtime" || name === "antd") return require(name);
  const file = name.endsWith(".tsx") ? name : name + ".ts";
  const source = readFileSync(join(__dirname, "../src/app/(console)/integration/dy-ip", file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  const stats = {};
  new Function("exports", "require", outputText)(stats, loadStats);
  return stats;
}
const { admissionRow, recentStats, unusedExpiry, availabilityText } = loadStats("pool-stats");

test("admission rate and non-admissions exclude fetches without a recorded outcome", () => {
  const admission = { tracked: 15, admitted: 5, renewed: 1, duplicate: 2, other_group: 3, short_ttl: 4 };
  const row = admissionRow({ name: "former-instance", fetched: 35, admission });
  assert.deepEqual(row, {
    name: "former-instance", fetched: 35, ...admission, untracked: 20, notAdmitted: 10, rate: "33.33%",
  });
  assert.equal(row.notAdmitted, row.renewed + row.duplicate + row.other_group + row.short_ttl);
});

test("old or empty admission data stays distinct from a measured zero admission rate", () => {
  const zero = { tracked: 0, admitted: 0, renewed: 0, duplicate: 0, other_group: 0, short_ttl: 0 };
  for (const admission of [undefined, zero]) {
    const row = admissionRow({ fetched: 10, admission });
    assert.equal(row.untracked, 10);
    assert.equal(row.rate, "—");
    assert.equal(row.admitted, undefined);
    assert.equal(row.notAdmitted, undefined);
    assert.equal(row.renewed, undefined);
  }
  const row = admissionRow({ fetched: 10, admission: { ...zero, tracked: 10, duplicate: 10 } });
  assert.equal(row.rate, "0.00%");
  assert.equal(row.untracked, 0);
  assert.equal(row.notAdmitted, 10);
  assert.equal(row.renewed, 0);
});

test("the selected day's instances render historical names, measured counts and missing outcomes", () => {
  const { InstanceAdmissions } = loadStats("InstanceAdmissions.tsx");
  const instances = [
    { name: "moved", fetched: 35, admission: { tracked: 15, admitted: 5, renewed: 1, duplicate: 2, other_group: 3, short_ttl: 4 } },
    { name: "deleted", fetched: 17 },
  ];
  const html = require("react-dom/server").renderToStaticMarkup(
    require("react").createElement(InstanceAdmissions, { instances, label: "12月30日" }));
  assert.match(html, /12月30日实例入池情况/);
  const cells = [...html.matchAll(/<td\b[^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, "")).filter(Boolean);
  assert.deepEqual(cells, [
    "moved", "35", "15", "20", "5", "33.33%", "10", "1", "2", "3", "4",
    "deleted", "17", "—", "17", "—", "—", "—", "—", "—", "—", "—",
  ]);
});

test("only full-window samples can show an average or gap, including measured zeros", () => {
  assert.deepEqual(recentStats({}), { count: "—", average: "—", gap: "—" });
  const pool = { comparable_60s: 0, use_60s_avg: 0, use_60s_gap: 0 };
  assert.deepEqual(recentStats(pool), { count: 0, average: "—", gap: "—" });
  assert.deepEqual(recentStats({ ...pool, comparable_60s: 20 }), { count: 20, average: 0, gap: 0 });
  assert.deepEqual(recentStats({ comparable_60s: 5, use_60s_avg: 2.4, use_60s_gap: 1 }), { count: 5, average: 2.4, gap: 1 });
});

test("unused expiry rate uses tracked expirations only and distinguishes missing data from zero", () => {
  assert.deepEqual(unusedExpiry({ expired: 30, expired_tracked: 4, expired_unused: 1, evicted: 2 }),
    { count: 1, rate: "25.00%", tracked: 4 });
  assert.equal(unusedExpiry({ expired_tracked: 4, expired_unused: 0 }).rate, "0.00%");
  assert.equal(unusedExpiry({ expired: 30 }).count, "—");
  assert.equal(unusedExpiry({ expired: 30, expired_tracked: 0, expired_unused: 0 }).count, "—");
  assert.deepEqual(unusedExpiry({ expired: 0, expired_tracked: 0, expired_unused: 0 }),
    { count: 0, rate: "—", tracked: 0 });
});

test("new admissions, demotions and missing observations stay distinct", () => {
  assert.equal(availabilityText({ remaining: 60 }), "—");
  assert.equal(availabilityText({ remaining: 60, age_seconds: 20, available_60s: 20 }), "20 秒 · 新入池");
  assert.equal(availabilityText({ remaining: 9, age_seconds: 90, available_60s: 0 }), "0 秒 · 临期");
  assert.equal(availabilityText({ remaining: 10, age_seconds: 90, available_60s: 30 }), "30 秒 · 未纳入");
  assert.equal(availabilityText({ remaining: 10, age_seconds: 90, available_60s: 60, comparable_60s: true }), "60 秒");
});
