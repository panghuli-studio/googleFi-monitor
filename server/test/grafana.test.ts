import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const dashboard = JSON.parse(readFileSync(new URL("../../deploy/grafana/googlefi-monitor.json", import.meta.url), "utf8"));

test("card panels collapse deployment labels and attach current card names", () => {
  for (const panel of dashboard.panels.filter((p: { id: number }) => [9, 10, 14].includes(p.id))) {
    for (const target of panel.targets) {
      assert.match(target.expr, /max by \(namespace, card_id, role\)/);
      assert.match(target.expr, /job=~"\$job"/);
      assert.ok(target.expr.includes("@ ${__to:date:seconds}"));
      if (target.legendFormat) assert.match(target.legendFormat, /\{\{display_name\}\}/);
    }
  }
});

test("range queries return one named series per card across deployments", { skip: !process.env.PROMETHEUS_URL }, async () => {
  const now = Math.floor(Date.now() / 1000);
  const query = async (expr: string) => {
    const url = new URL("/api/v1/query_range", process.env.PROMETHEUS_URL);
    url.search = new URLSearchParams({ query: expr, start: String(now - 60 * 86400), end: String(now), step: "21600" }).toString();
    const response = await (await fetch(url)).json() as { status: string; data: { result: { metric: Record<string, string>; values: [number, string][] }[] } };
    assert.equal(response.status, "success", JSON.stringify(response));
    return response.data.result as { metric: Record<string, string>; values: [number, string][] }[];
  };
  const raw = await query('googlefi_usage_bytes{card_id=~".*"}');
  const rawIds = new Set(raw.map(s => s.metric.card_id));
  assert.ok(raw.length > rawIds.size, "fixture must include deployment churn");
  for (const target of dashboard.panels.find((p: { id: number }) => p.id === 10).targets) {
    // Existing production samples predate card_info; substitute only its input to exercise the real PromQL engine.
    const expr = target.expr.replaceAll("$card", ".*").replaceAll("$job", ".*").replaceAll("${__to:date:seconds}", String(now))
      .replace(/googlefi_card_info\{[^}]*\} @ [0-9]+/g, `label_replace((googlefi_limit_bytes{card_id=~".*"} @ ${now} > bool 0), "display_name", "Named $1", "card_id", "(.*)")`);
    const series = await query(expr);
    assert.equal(series.length, new Set(series.map(s => `${s.metric.namespace}:${s.metric.card_id}:${s.metric.role}`)).size);
    assert.ok(series.length > 0);
    assert.ok(series.every(s => s.metric.display_name === `Named ${s.metric.card_id}`));
    assert.ok(series.every(s => !("pod" in s.metric) && !("instance" in s.metric)));
    if (target.refId === "A") {
      assert.equal(series.length, rawIds.size);
      for (const s of series) {
        const expected = new Map<number, number>();
        for (const original of raw.filter(r => r.metric.card_id === s.metric.card_id && r.metric.namespace === s.metric.namespace && r.metric.role === s.metric.role)) {
          for (const [time, value] of original.values) expected.set(time, Math.max(expected.get(time) ?? -Infinity, Number(value)));
        }
        assert.deepEqual(s.values.map(([time, value]) => [time, Number(value)]), [...expected].sort(([a], [b]) => a - b));
      }
    }
  }
});
