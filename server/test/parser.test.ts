import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { htmlToText, LoginRequiredError, parseAccountEmail, parseAccountHtml, StructureError } from "../src/parser.ts";
import { CYCLE_END, CYCLE_START, DATA_A, DATA_B, DATA_C, FIXTURE, devicesSectionEntry, MAIN, variant, withRemoved, withUsage } from "./helpers.ts";

const FAMILY = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
const NEW_START = 1795593600;
const NEW_END = 1798185600;

function rawRecords(mutate: (records: unknown[][]) => void): string {
  return variant((text) => {
    const data = JSON.parse(text);
    mutate(data.records);
    return JSON.stringify(data);
  }, FAMILY);
}

function setRawRecord(record: unknown[], start: number, end: number, values: number[]) {
  record[10] = start;
  record[11] = end;
  record[20] = values;
  record[2] = [null, values.reduce((a, b) => a + b, 0)];
}

function summaryAndComponents(change?: (summaries: unknown[][], copy: unknown[][]) => void): string {
  return variant((text) => {
    const data = JSON.parse(text);
    const summaries = structuredClone(data.records);
    setRawRecord(summaries[0], NEW_START, NEW_END, [10, 20, 30]);
    setRawRecord(summaries[1], NEW_START, NEW_END, [40, 50, 60]);
    const copy = structuredClone(summaries);
    const component = structuredClone(summaries[0]);
    setRawRecord(component, NEW_START, NEW_END, [5, 10, 15]);
    data.records = [component, structuredClone(component), ...structuredClone(summaries)];
    change?.(summaries, copy);
    const block = Array(32).fill(null);
    block[31] = [null, null, null, summaries];
    const repeated = Array(32).fill(null);
    repeated[31] = [null, null, null, copy];
    data["4"] = [null, [[block, [[null, repeated]]]]];
    return JSON.stringify(data);
  }, FAMILY);
}

test("device summaries are not confused with their different component records elsewhere on the page", () => {
  const parsed = parseAccountHtml(summaryAndComponents());
  assert.equal(parsed.cycleStart, NEW_START);
  assert.deepEqual(parsed.cards.map((card) => card.deviceDaily), [[40, 50, 60], [10, 20, 30]]);
  assert.deepEqual(parsed.cards.map((card) => card.usageBytes), [150, 60]);
});

// Live page, 2026-12-01: a data-only SIM kept its list ID while its usage was filed under another device record,
// which only its details referenced.
function usageFiledElsewhere(referenced: boolean): string {
  const moved = "1999999999999999999";
  let own = "";
  const html = summaryAndComponents((summaries, copy) => {
    own = summaries[0][6] as string;
    for (const record of [summaries[0], copy[0]]) record[6] = moved;
  });
  return variant((text) => {
    if (!referenced) return text;
    const data = JSON.parse(text);
    const walk = (n: unknown): void => {
      if (!Array.isArray(n)) { if (n && typeof n === "object") Object.values(n).forEach(walk); return; }
      if (n.length === 2 && n[0] === `device-${own}` && JSON.stringify(n[1]).includes("Device details")) {
        let node = n[1] as unknown[];
        for (const i of [1, 1, 0, 2, 3]) node = node[i] as unknown[];
        node[1] = moved;
      }
      n.forEach(walk);
    };
    walk(data);
    return JSON.stringify(data);
  }, html);
}

test("a device whose usage is filed under a record its details reference uses that record", () => {
  const parsed = parseAccountHtml(usageFiledElsewhere(true));
  assert.deepEqual(parsed.cards.map((card) => card.deviceDaily), [[40, 50, 60], [10, 20, 30]]);
  assert.throws(() => parseAccountHtml(usageFiledElsewhere(false)), /缺少原始用量记录/);
});

test("conflicting copies of the device-summary source still reject the page", () => {
  const html = summaryAndComponents((_summaries, copy) => setRawRecord(copy[0], NEW_START, NEW_END, [11, 20, 30]));
  assert.throws(() => parseAccountHtml(html), /冲突/);
});

test("country components are summed by day while repeated summaries count only once", () => {
  for (const reverse of [false, true]) {
    const html = summaryAndComponents((summaries, copy) => {
      for (const rows of [summaries, copy]) {
        rows[0][4] = "CN";
        const hongKong = structuredClone(rows[0]);
        hongKong[4] = "HK";
        setRawRecord(hongKong, NEW_START, NEW_END, [0, 7]);
        rows.push(hongKong);
        if (reverse) rows.reverse();
      }
    });
    const card = parseAccountHtml(html).cards.find((c) => c.fiDeviceId === "device-sample-data")!;
    assert.deepEqual(card.deviceDaily, [10, 27, 30]);
    assert.equal(card.usageBytes, 67);
    assert.equal(card.dayStarts.length, 3);
  }
});

test("same-country conflicts and country records mixed with unclassified totals still fail", () => {
  for (const country of ["CN", null, "invalid"]) {
    const html = summaryAndComponents((summaries, copy) => {
      for (const rows of [summaries, copy]) {
        rows[0][4] = "CN";
        const other = structuredClone(rows[0]);
        other[4] = country;
        setRawRecord(other, NEW_START, NEW_END, [0, 7]);
        rows.push(other);
      }
    });
    assert.throws(() => parseAccountHtml(html), /冲突/);
  }
});

test("different countries cannot conceal conflicting copies or billing boundaries", () => {
  for (const boundary of [false, true]) {
    const html = summaryAndComponents((summaries, copy) => {
      for (const rows of [summaries, copy]) {
        rows[0][4] = "CN";
        const other = structuredClone(rows[0]);
        other[4] = "HK";
        setRawRecord(other, NEW_START, NEW_END, [7]);
        rows.push(other);
      }
      if (boundary) copy[2][11] = NEW_END + 86400;
      else setRawRecord(copy[2], NEW_START, NEW_END, [8]);
    });
    assert.throws(() => parseAccountHtml(html), /冲突/);
  }
});

test("an incomplete device-summary source cannot borrow records from components", () => {
  const html = summaryAndComponents((summaries, copy) => { summaries.pop(); copy.pop(); });
  assert.throws(() => parseAccountHtml(html), /缺少原始用量记录/);
});

test("an empty device-summary source cannot fall back to a billing component or chart template", () => {
  const html = summaryAndComponents((summaries, copy) => { summaries.length = 0; copy.length = 0; });
  assert.throws(() => parseAccountHtml(html), /设备合计用量来源没有可核对记录/);
});

test("parses the sanitized account page", () => {
  const r = parseAccountHtml(FIXTURE);
  assert.equal(r.accountId, "100000000001");
  assert.equal(r.cycleStart, CYCLE_START);
  assert.equal(r.cycleEnd, CYCLE_END);
  assert.deepEqual(
    r.cards.map((c) => [c.fiDeviceId, c.name, c.role, c.statusText]),
    [
      [MAIN, "Main Phone", "main", null],
      [DATA_A, "Data SIM A", "data_only", "Active"],
      [DATA_B, "Data SIM B", "data_only", "Active"],
      [DATA_C, "Data SIM C", "data_only", "Active"],
    ],
  );
  const main = r.cards[0];
  assert.equal(main.usageBytes, 189246221);
  assert.equal(main.displayText, "0.18 GB");
  assert.equal(main.dayStarts.length, 30);
  assert.equal(main.deviceDaily[0], 189246221);
  assert.equal(main.tetheredDaily, null);
  for (const c of r.cards.slice(1)) {
    assert.equal(c.usageBytes, 0);
    assert.equal(c.displayText, "0 GB");
    assert.equal(c.tetheredDaily?.length, 30);
  }
  assert.equal(r.accountDaily?.allDevices[0], 193378205);
});

test("subscriptions in the device list are not cards", () => {
  assert.ok(FIXTURE.includes("sirius-7"));
  assert.ok(!parseAccountHtml(FIXTURE).cards.some((c) => !c.fiDeviceId.startsWith("device-")));
});

test("removed devices are counted without becoming cards or breaking the strict list checks", () => {
  assert.equal(parseAccountHtml(FIXTURE).removedDevices, 0);
  const page = withRemoved([DATA_C], 2);
  assert.ok(!page.includes(DATA_C.slice("device-".length)));
  const parsed = parseAccountHtml(page);
  assert.equal(parsed.removedDevices, 2);
  assert.deepEqual(parsed.cards.map((c) => c.fiDeviceId), [MAIN, DATA_A, DATA_B]);
});

test("removed entries count only in a section that also lists devices", () => {
  const stray = variant((text) => {
    const d = JSON.parse(text);
    d["3"][27].push([devicesSectionEntry("(Removed device)", "Inactive")]);
    return JSON.stringify(d);
  });
  assert.equal(parseAccountHtml(stray).removedDevices, 0);
});

test("sums the daily Device series as the cycle usage", () => {
  const r = parseAccountHtml(withUsage({ [DATA_A]: 5_000_000_000 }));
  assert.equal(r.cards.find((c) => c.fiDeviceId === DATA_A)?.usageBytes, 5_000_000_000);
});

test("a redirect to the Google sign-in page is a login failure", () => {
  assert.throws(() => parseAccountHtml("<html></html>", "https://accounts.google.com/v3/signin/identifier?continue=x"), LoginRequiredError);
});

test("missing page data is a structure error, not zero usage", () => {
  assert.throws(() => parseAccountHtml("<html><body>Google Fi</body></html>"), StructureError);
});

test("a missing Daily series fails the whole parse", () => {
  const html = variant((t) => t.replaceAll('"Daily"', '"Weekly"'));
  assert.throws(() => parseAccountHtml(html), /Daily/);
});

test("usage arrays of the wrong length are rejected", () => {
  const html = variant((t) => t.replace("[189246221, 0, 0,", "[189246221, 0,"));
  assert.throws(() => parseAccountHtml(html), /长度/);
});

test("non-numeric usage values are rejected", () => {
  const html = variant((t) => t.replace("[189246221, 0,", '["189246221", 0,'));
  assert.throws(() => parseAccountHtml(html), StructureError);
});

test("a missing cycle end is rejected", () => {
  const html = variant((t) => t.replace("Cycle ends", "Cycle stops"));
  assert.throws(() => parseAccountHtml(html), /Cycle ends/);
});

test("the family account uses device-bound raw usage records rather than the empty chart template", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const r = parseAccountHtml(html);
  assert.equal(r.accountId, "100000000002");
  assert.equal(r.cycleStart, 1792911600);
  assert.equal(r.cycleEnd, 1795593600);
  assert.deepEqual(r.cards.map((c) => [c.fiDeviceId, c.role, c.usageBytes, c.displayText]), [
    ["device-sample-main", "main", 39159900, "0.04 GB"],
    ["device-sample-data", "data_only", 138361312, "0.13 GB"],
  ]);
  assert.equal(r.cards[0].dayStarts.length, 31);
  assert.equal(r.cards[0].dayStarts[8] - r.cards[0].dayStarts[7], 90000);
  assert.equal(r.cards[0].deviceDaily[30], 39159900);
  assert.equal(r.cards[0].tetheredDaily, null);
  assert.equal(r.accountDaily, null);
});

test("raw usage is rejected when a nonzero card record is missing, identities conflict, or totals and dates disagree", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const mutations: ((records: unknown[][]) => void)[] = [
    (records) => { records.pop(); },
    (records) => { records[0][5] = "other-account"; },
    (records) => { records[0][2] = [null, 1]; },
    (records) => { records[0][20] = [138361311]; },
    (records) => { records[0][11] = 1795593601; },
    (records) => {
      const conflicting = structuredClone(records[0]);
      conflicting[2] = [null, 31];
      conflicting[20] = Array(31).fill(1);
      records.push(conflicting);
    },
  ];
  for (const mutate of mutations) {
    const changed = variant((text) => {
      const data = JSON.parse(text);
      mutate(data.records);
      return JSON.stringify(data);
    }, html);
    assert.throws(() => parseAccountHtml(changed), StructureError);
  }
});

test("identical raw records embedded in several page blocks are not counted twice", () => {
  const html = readFileSync(new URL("./fixtures/account-family-2026-11.html", import.meta.url), "utf8");
  const duplicated = variant((text) => {
    const data = JSON.parse(text);
    data.copy = structuredClone(data.records);
    return JSON.stringify(data);
  }, html);
  assert.deepEqual(parseAccountHtml(duplicated), parseAccountHtml(html));
});

test("a newly activated SIM displaying zero has zero usage when Fi omits its raw record", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const r = parseAccountHtml(html);
  const unused = r.cards.find((c) => c.fiDeviceId === "device-sample-new");
  assert.ok(unused);
  assert.equal(unused.role, "data_only");
  assert.equal(unused.usageBytes, 0);
  assert.equal(unused.displayText, "0 GB");
  assert.deepEqual(unused.dayStarts, r.cards[0].dayStarts);
  assert.deepEqual(unused.deviceDaily, Array(31).fill(0));
  assert.equal(r.cards[0].usageBytes, 39159900);
  assert.equal(r.cards[1].usageBytes, 138361312);
});

test("an unused card can be first in the list without losing the verified account cycle", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const reordered = variant((text) => {
    const data = JSON.parse(text);
    data.devices.unshift(data.devices.pop());
    return JSON.stringify(data);
  }, html);
  const r = parseAccountHtml(reordered);
  assert.equal(r.cards[0].fiDeviceId, "device-sample-new");
  assert.equal(r.cards[0].usageBytes, 0);
  assert.equal(r.cycleStart, 1792911600);
  assert.equal(r.cycleEnd, 1795593600);
});

test("omitted usage cannot invent a billing cycle when no verified cycle exists", () => {
  const html = readFileSync(new URL("./fixtures/account-family-new-sim-2026-11.html", import.meta.url), "utf8");
  const noRecords = variant((text) => {
    const data = JSON.parse(text);
    data.records = [];
    return JSON.stringify(data);
  }, html);
  assert.throws(() => parseAccountHtml(noRecords), /找不到账期终点/);
});

test("inconsistent account ids are rejected", () => {
  const html = variant((t) => t.replace('"100000000001"]]]', '"999"]]]'));
  assert.throws(() => parseAccountHtml(html), /账号标识/);
});

test("a new billing cycle accepts a one-day usage prefix without inventing future daily readings", () => {
  const html = rawRecords((records) => {
    setRawRecord(records[0], NEW_START, NEW_END, [1234]);
    setRawRecord(records[1], NEW_START, NEW_END, [5678]);
  });
  const r = parseAccountHtml(html);
  assert.equal(r.cycleStart, NEW_START);
  assert.equal(r.cycleEnd, NEW_END);
  for (const card of r.cards) {
    assert.deepEqual(card.dayStarts, [NEW_START]);
    assert.deepEqual(card.deviceDaily, [card.fiDeviceId === "device-sample-main" ? 5678 : 1234]);
    assert.equal(card.usageBytes, card.deviceDaily[0]);
  }
});

test("different cards can report different daily prefix lengths within the same complete billing cycle", () => {
  const html = rawRecords((records) => {
    setRawRecord(records[0], NEW_START, NEW_END, [10]);
    setRawRecord(records[1], NEW_START, NEW_END, [20, 30]);
  });
  const r = parseAccountHtml(html);
  assert.equal(r.cycleStart, NEW_START);
  assert.equal(r.cycleEnd, NEW_END);
  assert.deepEqual(r.cards.find((c) => c.fiDeviceId === "device-sample-data")?.deviceDaily, [10]);
  assert.deepEqual(r.cards.find((c) => c.fiDeviceId === "device-sample-main")?.deviceDaily, [20, 30]);
});

test("a page containing previous and new billing cycles selects the new cycle regardless of record order", () => {
  for (const currentFirst of [false, true]) {
    const html = rawRecords((records) => {
      const previous = [...records];
      const current = structuredClone(records);
      setRawRecord(current[0], NEW_START, NEW_END, [11]);
      setRawRecord(current[1], NEW_START, NEW_END, [22]);
      records.splice(0, records.length, ...(currentFirst ? [...current, ...previous] : [...previous, ...current]));
    });
    const r = parseAccountHtml(html);
    assert.equal(r.cycleStart, NEW_START);
    assert.equal(r.cycleEnd, NEW_END);
    assert.equal(r.cards.find((c) => c.fiDeviceId === "device-sample-data")?.usageBytes, 11);
    assert.equal(r.cards.find((c) => c.fiDeviceId === "device-sample-main")?.usageBytes, 22);
  }
});

test("a cumulative summary explained entirely by historical records means no usage in the newest cycle", () => {
  const html = rawRecords((records) => {
    const currentMain = structuredClone(records[1]);
    setRawRecord(currentMain, NEW_START, NEW_END, [22]);
    records.push(currentMain);
  });
  const parsed = parseAccountHtml(html);
  const unused = parsed.cards.find((c) => c.fiDeviceId === "device-sample-data")!;
  assert.equal(unused.usageBytes, 0);
  assert.equal(unused.displayText, "0.13 GB");
  assert.deepEqual(unused.deviceDaily, [0]);
  assert.deepEqual(unused.dayStarts, [NEW_START]);
  const duplicated = variant((text) => {
    const data = JSON.parse(text);
    data.records.push(structuredClone(data.records[0]));
    return JSON.stringify(data);
  }, html);
  assert.equal(parseAccountHtml(duplicated).cards.find((c) => c.fiDeviceId === unused.fiDeviceId)?.usageBytes, 0);
  const unexplained = variant((text) => text.replace("0.13", "0.54"), html);
  assert.throws(() => parseAccountHtml(unexplained), /缺少原始用量记录/);
});

test("historical country components explain a cumulative display without double-counting copies", () => {
  const html = rawRecords((records) => {
    const currentMain = structuredClone(records[1]);
    setRawRecord(currentMain, NEW_START, NEW_END, [22]);
    const other = structuredClone(records[0]);
    records[0][4] = "CN";
    records[0][20] = [...Array(30).fill(0), 100000000];
    records[0][2] = [null, 100000000];
    other[4] = "HK";
    other[20] = [...Array(30).fill(0), 38361312];
    other[2] = [null, 38361312];
    records.push(other, structuredClone(other), currentMain);
  });
  const card = parseAccountHtml(html).cards.find((c) => c.fiDeviceId === "device-sample-data")!;
  assert.equal(card.displayText, "0.13 GB");
  assert.equal(card.usageBytes, 0);
});

test("a missing current record cannot be inferred from corrupt or conflicting historical totals", () => {
  for (const conflict of [false, true]) {
    const html = rawRecords((records) => {
      const currentMain = structuredClone(records[1]);
      setRawRecord(currentMain, NEW_START, NEW_END, [22]);
      records.push(currentMain);
      if (conflict) {
        const other = structuredClone(records[0]);
        setRawRecord(other, 1792911600, NEW_START, Array(31).fill(1));
        records.push(other);
      } else records[0][2] = [null, 1];
    });
    assert.throws(() => parseAccountHtml(html), /缺少原始用量记录/);
  }
});

test("overlapping historical cycles cannot be added together to explain a cumulative summary", () => {
  for (const startOffset of [0, 86400]) {
    const html = rawRecords((records) => {
      const currentMain = structuredClone(records[1]);
      setRawRecord(currentMain, NEW_START, NEW_END, [22]);
      const overlapping = structuredClone(records[0]);
      const start = 1792911600 + startOffset;
      const end = Temporal.Instant.fromEpochMilliseconds(start * 1000).toZonedDateTimeISO("America/Los_Angeles").add({ days: 30 }).epochMilliseconds / 1000;
      setRawRecord(overlapping, start, end, [138361312, ...Array(29).fill(0)]);
      records.push(overlapping, currentMain);
    });
    const doubled = variant((text) => text.replace("0.13", "0.26"), html);
    assert.throws(() => parseAccountHtml(doubled), /缺少原始用量记录/);
  }
});

test("identical current prefixes are deduplicated but conflicting records for the same device and cycle fail", () => {
  const html = rawRecords((records) => {
    setRawRecord(records[0], NEW_START, NEW_END, [11]);
    setRawRecord(records[1], NEW_START, NEW_END, [22]);
    records.push(structuredClone(records[0]));
  });
  assert.equal(parseAccountHtml(html).cards.find((c) => c.fiDeviceId === "device-sample-data")?.usageBytes, 11);
  const conflict = variant((text) => {
    const data = JSON.parse(text);
    setRawRecord(data.records[2], NEW_START, NEW_END, [12]);
    return JSON.stringify(data);
  }, html);
  assert.throws(() => parseAccountHtml(conflict), /冲突/);
  const longer = variant((text) => {
    const data = JSON.parse(text);
    setRawRecord(data.records[2], NEW_START, NEW_END, [11, 0]);
    return JSON.stringify(data);
  }, html);
  assert.throws(() => parseAccountHtml(longer), /冲突/);
});

test("partial raw prefixes still reject incorrect totals, overflowing days and invalid full-cycle boundaries", () => {
  const mutations: ((record: unknown[]) => void)[] = [
    (record) => { record[2] = [null, 99]; },
    (record) => { record[20] = []; record[2] = [null, 0]; },
    (record) => { setRawRecord(record, NEW_START, NEW_END, Array(31).fill(1)); },
    (record) => { record[10] = NEW_START + 3600; record[11] = NEW_END + 3600; },
    (record) => { record[11] = NEW_END + 1; },
    (record) => { record[11] = NEW_START + 26 * 86400; },
    (record) => { record[11] = NEW_START + 33 * 86400; },
  ];
  for (const mutate of mutations) {
    const html = rawRecords((records) => {
      for (const record of records) setRawRecord(record, NEW_START, NEW_END, [1]);
      mutate(records[0]);
    });
    assert.throws(() => parseAccountHtml(html), StructureError);
  }
});

test("partial raw prefixes follow Pacific calendar days across both daylight-saving transitions", () => {
  for (const [month, gap] of [[3, 82800], [11, 90000]] as const) {
    const start = Temporal.ZonedDateTime.from({ timeZone: "America/Los_Angeles", year: 2026, month, day: 1, hour: 0 });
    const cycleStart = start.epochMilliseconds / 1000;
    const cycleEnd = start.add({ days: 30 }).epochMilliseconds / 1000;
    const html = rawRecords((records) => {
      for (const record of records) setRawRecord(record, cycleStart, cycleEnd, Array(10).fill(1));
    });
    const r = parseAccountHtml(html);
    assert.equal(r.cycleEnd, cycleEnd);
    for (const card of r.cards) {
      assert.equal(card.dayStarts.length, 10);
      assert.equal(card.usageBytes, 10);
      assert.ok(card.dayStarts.slice(1).some((t, i) => t - card.dayStarts[i] === gap));
      assert.deepEqual(card.dayStarts, Array.from({ length: 10 }, (_, i) => start.add({ days: i }).epochMilliseconds / 1000));
    }
  }
});

test("display text keeps no markup from nested tags", () => {
  assert.equal(htmlToText("<span>0.18\u00a0GB</span>"), "0.18 GB");
  assert.equal(htmlToText("<scr<script>ipt>alert(1)</scr</script>ipt>0.18 GB"), "iptalert(1)ipt0.18 GB");
  assert.ok(!/[<>]/.test(htmlToText("<<b>script>x</b>")));
});

test("the account email is read from Google's page data or the account button, and is optional", () => {
  assert.equal(parseAccountEmail('<script>window.WIZ_global_data = {"oPEP7c":"someone@example.com","x":1};</script>'), "someone@example.com");
  assert.equal(parseAccountEmail('<a aria-label="Google Account: Some One (someone@example.com)" href="#">'), "someone@example.com");
  assert.equal(parseAccountEmail(FIXTURE), null);
});

test("negative carrier billing adjustments net across countries and clamp net-negative days to zero", () => {
  const netted = summaryAndComponents((summaries, copy) => {
    const adjustment = structuredClone(summaries[1]);
    adjustment[4] = "US";
    setRawRecord(adjustment, NEW_START, NEW_END, [-500, 0, -100]);
    const positive = structuredClone(summaries[1]);
    positive[4] = "CN";
    setRawRecord(positive, NEW_START, NEW_END, [1000, 2000, 3000]);
    summaries[0][4] = "CN";
    summaries.splice(1, 1, adjustment, positive);
    copy.splice(0, copy.length, ...structuredClone(summaries));
  });
  const mainNet = parseAccountHtml(netted).cards.find((c) => c.fiDeviceId === "device-sample-main")!;
  assert.deepEqual(mainNet.deviceDaily, [500, 2000, 2900]);
  assert.equal(mainNet.usageBytes, 5400);

  const negativeOnly = summaryAndComponents((summaries, copy) => {
    summaries[1][4] = "US";
    setRawRecord(summaries[1], NEW_START, NEW_END, [-500, 0, -100]);
    copy.splice(0, copy.length, ...structuredClone(summaries));
  });
  const mainClamped = parseAccountHtml(negativeOnly).cards.find((c) => c.fiDeviceId === "device-sample-main")!;
  assert.deepEqual(mainClamped.deviceDaily, [0, 0, 0]);
  assert.equal(mainClamped.usageBytes, 0);

  const badTotal = summaryAndComponents((summaries, copy) => {
    summaries[1][4] = "US";
    setRawRecord(summaries[1], NEW_START, NEW_END, [-500, 0, -100]);
    summaries[1][2] = [null, -550];
    copy.splice(0, copy.length, ...structuredClone(summaries));
  });
  assert.throws(() => parseAccountHtml(badTotal), StructureError);
});

test("a new billing cycle is selected when only a referenced device record has current-cycle usage", () => {
  const ROLLOVER_START = 1798185600;
  const ROLLOVER_END = 1800864000;
  const moved = "1999999999999999999";
  let own = "";
  const html = summaryAndComponents((summaries, copy) => {
    own = summaries[0][6] as string;
    summaries[1][4] = "US";
    setRawRecord(summaries[1], NEW_START, NEW_END, [-500, 0, -100]);
    const currentRef = structuredClone(summaries[0]);
    currentRef[4] = "CN";
    currentRef[6] = moved;
    setRawRecord(currentRef, ROLLOVER_START, ROLLOVER_END, [123456]);
    summaries.push(currentRef);
    copy.splice(0, copy.length, ...structuredClone(summaries));
  });
  const linked = variant((text) => {
    const data = JSON.parse(text.replace(/0\.04(?:\u00a0| )GB/g, "0 GB"));
    const walk = (n: unknown): void => {
      if (!Array.isArray(n)) { if (n && typeof n === "object") Object.values(n).forEach(walk); return; }
      if (n.length === 2 && n[0] === `device-${own}` && JSON.stringify(n[1]).includes("Device details")) {
        let node = n[1] as unknown[];
        for (const i of [1, 1, 0, 2, 3]) node = node[i] as unknown[];
        node[1] = moved;
      }
      n.forEach(walk);
    };
    walk(data);
    return JSON.stringify(data);
  }, html);
  const parsed = parseAccountHtml(linked);
  assert.equal(parsed.cycleStart, ROLLOVER_START);
  assert.equal(parsed.cycleEnd, ROLLOVER_END);
  assert.equal(parsed.cards.find((c) => c.fiDeviceId === `device-${own}`)?.usageBytes, 123456);
  assert.equal(parsed.cards.find((c) => c.fiDeviceId === "device-sample-main")?.usageBytes, 0);
});
