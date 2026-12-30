const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

function loadStats(name) {
  const source = readFileSync(join(__dirname, "../src/app/(console)/integration/dy-ip", name + ".ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const stats = {};
  new Function("exports", "require", outputText)(stats, loadStats);
  return stats;
}
const { recentStats, unusedExpiry, availabilityText } = loadStats("pool-stats");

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
