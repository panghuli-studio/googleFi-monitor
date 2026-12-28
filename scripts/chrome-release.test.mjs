import assert from "node:assert/strict";
import { test } from "node:test";
import { release } from "./chrome-release.mjs";

const name = "publishers/265000d4-b466-46fa-963a-95ded3abd2cf/items/oamlgbandmlhnepfjennbkakemkpoimk";
const revision = (state, crxVersion) => ({ state, distributionChannels: [{ crxVersion }] });
const live = { name, publishedItemRevisionStatus: revision("PUBLISHED", "0.4.1") };
const staged = { ...live, submittedItemRevisionStatus: revision("STAGED", "0.4.2") };

function mockStore(t, responses) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { pathname, origin } = new URL(url);
    assert.equal(origin, "https://chromewebstore.googleapis.com");
    assert.equal(init.headers.Authorization, "Bearer example");
    const action = pathname.split(":").at(-1);
    assert.equal(pathname, `${action === "upload" ? "/upload" : ""}/v2/${name}:${action}`);
    if (action === "upload") for await (const chunk of init.body) assert.ok(chunk.length);
    requests.push([init.method, action, action === "publish" && JSON.parse(init.body).publishType]);
    assert.ok(responses.length, "Unexpected API request");
    return Response.json(responses.shift());
  });
  return requests;
}

test("status only reads and writes refuse pending reviews, stale versions and mismatched approvals", async t => {
  const calls = mockStore(t, [live, { ...live, submittedItemRevisionStatus: revision("PENDING_REVIEW", "0.4.2") }, live, staged, live]);
  assert.deepEqual(await release("status", "", "example"), live);
  await assert.rejects(release("submit", "0.4.3", "example"), /active submission/);
  await assert.rejects(release("submit", "0.4.1", "example"), /increase/);
  await assert.rejects(release("publish", "0.4.3", "example"), assert.AssertionError);
  await assert.rejects(release("publish", "0.4.2", "example"), assert.AssertionError);
  await assert.rejects(release("status", "", ""), /Missing/);
  assert.equal(calls.length, 5);
  assert.ok(calls.every(([method, action]) => method === "GET" && action === "fetchStatus"));
});

test("submit uploads once, requests automatic publication and verifies the version", async t => {
  const calls = mockStore(t, [live, live, { uploadState: "SUCCEEDED" }, { state: "PENDING_REVIEW" }, { ...live, submittedItemRevisionStatus: revision("PENDING_REVIEW", "0.4.2") }]);
  await release("submit", "0.4.2", "example", import.meta.filename);
  assert.deepEqual(calls.filter(([method]) => method === "POST"), [["POST", "upload", false], ["POST", "publish", "DEFAULT_PUBLISH"]]);
  assert.equal(calls.at(-1)[1], "fetchStatus");
});

test("an unfinished upload stops before submission", async t => {
  const calls = mockStore(t, [live, live, { uploadState: "IN_PROGRESS" }]);
  await assert.rejects(release("submit", "0.4.2", "example", import.meta.filename));
  assert.equal(calls.at(-1)[1], "upload");
});

test("publish releases only the staged version and requires a matching live receipt", async t => {
  const calls = mockStore(t, [staged, { state: "PUBLISHED" }, { name, publishedItemRevisionStatus: revision("PUBLISHED", "0.4.2") },
    staged, { state: "PUBLISHED" }, live]);
  await release("publish", "0.4.2", "example");
  assert.deepEqual(calls[1], ["POST", "publish", "DEFAULT_PUBLISH"]);
  await assert.rejects(release("publish", "0.4.2", "example"), assert.AssertionError);
});
