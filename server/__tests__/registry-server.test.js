const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const path = require("path");
const { request } = require("node:http");
const { spawn } = require("child_process");
const { once } = require("events");
const { createInterface } = require("node:readline");
const { Readable } = require("node:stream");

let portCounter = 4700;

function allocatePort() {
  portCounter += 1;
  return portCounter;
}

async function waitForReady(child) {
  return new Promise((resolve, reject) => {
    let stderrBuffer = "";
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for registry server to start"));
    }, 5000);

    const onStdout = (chunk) => {
      const text = chunk.toString();
      if (text.includes("Agrinet registry server listening")) {
        cleanup();
        resolve();
      }
    };

    const onStderr = (chunk) => {
      stderrBuffer += chunk.toString();
    };

    const onExit = (code) => {
      cleanup();
      reject(
        new Error(
          `Registry server exited early with code ${code ?? "null"}: ${stderrBuffer}`
        )
      );
    };

    const onError = (error) => {
      cleanup();
      reject(error);
    };

    const cleanup = () => {
      clearTimeout(timeout);
      child.stdout.off("data", onStdout);
      child.stderr.off("data", onStderr);
      child.off("exit", onExit);
      child.off("error", onError);
    };

    child.stdout.on("data", onStdout);
    child.stderr.on("data", onStderr);
    child.on("exit", onExit);
    child.on("error", onError);
  });
}

async function startRegistryProcess({ port, env = {}, nodeArgs = [] }) {
  const tempDir = await mkdtemp(path.join(tmpdir(), "agrinet-registry-test-"));
  const dataFile = path.join(tempDir, "nodes.json");
  const seedPath = path.join(tempDir, "seed.json");
  await writeFile(
    seedPath,
    JSON.stringify({ type: "FeatureCollection", features: [] }),
    "utf8"
  );

  const child = spawn(process.execPath, [...nodeArgs, path.join(__dirname, "..", "registry-server.js")], {
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      REGISTRY_DATA_FILE: dataFile,
      REGISTRY_STATIC_SEED_FILE: seedPath,
      REGISTRY_WRITE_TOKEN: "test-write-token",
      REGISTRY_READ_ORIGINS: "*",
      REGISTRY_WRITE_ORIGINS: "*",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await waitForReady(child);
  child.stdout.resume();

  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    async cleanup() {
      if (child.exitCode === null) {
        child.kill();
        try {
          await once(child, "exit");
        } catch (error) {
          // ignore errors when shutting down the child process
        }
      }
      await rm(tempDir, { recursive: true, force: true });
    },
  };
}

async function postJson(url, body, token) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return response;
}

async function putJson(url, body, token) {
  const response = await fetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return response;
}

async function getJson(url) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
    },
  });
  const json = await response.json();
  return { response, json };
}

async function deleteRequest(url, token) {
  return fetch(url, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
}

const WRITE_TOKEN = "test-write-token";

test("registry writes serialize updates only while a stream is subscribed", { timeout: 120_000 }, async (t) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "agrinet-stream-test-"));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  const traceFile = path.join(tempDir, "frames");
  await writeFile(traceFile, "");

  const context = await startRegistryProcess({
    port: allocatePort(),
    env: { REGISTRY_RATE_LIMIT_MAX_WRITES: "0", REGISTRY_TEST_FRAME_TRACE: traceFile },
    nodeArgs: ["--require", path.join(__dirname, "../fixtures/trace-stream-frames.cjs")],
  });
  t.after(() => context.cleanup());

  const registryUrl = `${context.baseUrl}/api/nodes`;
  const registered = await postJson(registryUrl, {
    type: "Feature",
    properties: { id: "stream-test", node_name: "Stream Test", node_type: "Service" },
    geometry: { type: "Point", coordinates: [10, 10] },
  }, WRITE_TOKEN);
  assert.equal(registered.status, 201);
  let currentFeature = await registered.json();
  await writeFile(traceFile, "");

  const pingUrl = `${registryUrl}/stream-test/ping`;
  for (let index = 0; index < 1000; index += 1) {
    const response = await putJson(pingUrl, {}, WRITE_TOKEN);
    assert.equal(response.status, 200);
    currentFeature = await response.json();
  }
  const idleFrameCount = (await readFile(traceFile)).length;
  await writeFile(traceFile, "");

  const stream = await fetch(`${registryUrl}/stream`, { signal: t.signal });
  assert.equal(stream.status, 200);
  const input = Readable.fromWeb(stream.body);
  const lines = createInterface({ input });
  const iterator = lines[Symbol.asyncIterator]();
  async function expectFrame(feature) {
    let frame = await iterator.next();
    while (frame.value === ": keep-alive") {
      assert.equal((await iterator.next()).value, "");
      frame = await iterator.next();
    }
    assert.match(frame.value, /^data: /);
    assert.deepEqual(JSON.parse(frame.value.slice(6)), {
      type: "FeatureCollection",
      features: [feature],
    });
    assert.equal((await iterator.next()).value, "");
  }

  try {
    await expectFrame(currentFeature);
    for (let index = 0; index < 1000; index += 1) {
      const response = await putJson(pingUrl, {}, WRITE_TOKEN);
      assert.equal(response.status, 200);
      await expectFrame(await response.json());
    }
    assert.equal((await readFile(traceFile)).length, 1001, "initial frame plus 1000 updates");
    assert.equal(idleFrameCount, 0, "idle writes must not serialize stream frames");
  } finally {
    lines.close();
    if (!input.closed) {
      const closed = once(input, "close");
      input.destroy();
      await closed;
    }
  }
});

async function readKeepAliveTimers(traceFile) {
  return Number(await readFile(traceFile, "utf8"));
}

async function waitFor(condition, message) {
  const deadline = Date.now() + 5000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function openStream(url) {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  assert.equal(response.status, 200);
  const input = Readable.fromWeb(response.body);
  // Closing a stream aborts its request; that abort is expected, not a failure.
  input.on("error", () => {});
  const lines = createInterface({ input });
  const iterator = lines[Symbol.asyncIterator]();
  return {
    async nextKeepAlive() {
      for (;;) {
        const { value, done } = await iterator.next();
        if (done) throw new Error("stream ended before a keepalive");
        if (value === ": keep-alive") return;
      }
    },
    close() {
      lines.close();
      input.destroy();
      controller.abort();
    },
  };
}

test("registry streams share one keepalive timer", { timeout: 60_000 }, async (t) => {
  const tempDir = await mkdtemp(path.join(tmpdir(), "agrinet-keepalive-test-"));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  const traceFile = path.join(tempDir, "timers");

  const context = await startRegistryProcess({
    port: allocatePort(),
    env: { REGISTRY_TEST_KEEPALIVE_TRACE: traceFile, REGISTRY_TEST_KEEPALIVE_MS: "50" },
    nodeArgs: ["--require", path.join(__dirname, "../fixtures/count-keepalive-timers.cjs")],
  });
  t.after(() => context.cleanup());
  const streamUrl = `${context.baseUrl}/api/nodes/stream`;
  assert.equal(await readKeepAliveTimers(traceFile), 0);

  const streams = [];
  t.after(() => streams.forEach((stream) => stream.close()));
  for (let index = 0; index < 100; index += 1) {
    streams.push(await openStream(streamUrl));
  }
  await Promise.all(streams.map((stream) => stream.nextKeepAlive()));
  assert.equal(await readKeepAliveTimers(traceFile), 1, "100 streams share one timer");

  streams.splice(0).forEach((stream) => stream.close());
  await waitFor(async () => (await readKeepAliveTimers(traceFile)) === 0,
    "the timer stops after the last stream closes");

  const next = await openStream(streamUrl);
  streams.push(next);
  await next.nextKeepAlive();
  assert.equal(await readKeepAliveTimers(traceFile), 1, "keepalives resume for a new stream");
});

test("registry server safeguards", async (t) => {
  await t.test("rejects invalid contact_email during registration", async () => {
    const context = await startRegistryProcess({ port: allocatePort() });
    try {
      const invalidResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Invalid Email Node",
            contact_email: "not-an-email",
            node_type: "Plan",
          },
          geometry: {
            type: "Point",
            coordinates: [36.82, -1.29],
          },
        },
        WRITE_TOKEN
      );

      assert.strictEqual(invalidResponse.status, 400);
      const invalidBody = await invalidResponse.json();
      assert.match(invalidBody.error, /contact_email/);

      const validResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Valid Node",
            contact_email: "ops@example.org",
            node_type: "Service",
            languages: ["English", "Swahili"],
          },
          geometry: {
            type: "Point",
            coordinates: [36.82, -1.29],
          },
        },
        WRITE_TOKEN
      );

      assert.strictEqual(validResponse.status, 201);
      const validBody = await validResponse.json();
      assert.equal(validBody.properties.contact_email, "ops@example.org");
      assert.ok(Array.isArray(validBody.properties.languages));
    } finally {
      await context.cleanup();
    }
  });

  await t.test("enforces write rate limiting", async () => {
    const context = await startRegistryProcess({
      port: allocatePort(),
      env: {
        REGISTRY_RATE_LIMIT_MAX_WRITES: "3",
        REGISTRY_RATE_LIMIT_WINDOW_MS: "60000",
      },
    });

    try {
      const createResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Rate Limited Node",
            contact_email: "ops@example.org",
            node_type: "Service",
          },
          geometry: {
            type: "Point",
            coordinates: [10, 10],
          },
        },
        WRITE_TOKEN
      );
      assert.strictEqual(createResponse.status, 201);

      const pingUrl = `${context.baseUrl}/api/nodes/rate-limited-node/ping`;
      const firstPing = await putJson(
        pingUrl,
        { last_seen: new Date().toISOString() },
        WRITE_TOKEN
      );
      assert.strictEqual(firstPing.status, 200);

      const secondPing = await putJson(
        pingUrl,
        { last_seen: new Date().toISOString() },
        WRITE_TOKEN
      );
      assert.strictEqual(secondPing.status, 200);

      const thirdPing = await putJson(
        pingUrl,
        { last_seen: new Date().toISOString() },
        WRITE_TOKEN
      );
      assert.strictEqual(thirdPing.status, 429);
      assert.ok(thirdPing.headers.get("retry-after"));
      const errorBody = await thirdPing.json();
      assert.match(errorBody.error, /Too many write requests/);

      const { json: metrics } = await getJson(
        `${context.baseUrl}/api/metrics`
      );
      assert.ok(metrics.rate_limit_blocked_total >= 1);
    } finally {
      await context.cleanup();
    }
  });

  await t.test("rejects invalid geometry during registration", async () => {
    const context = await startRegistryProcess({ port: allocatePort() });

    try {
      const response = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Bad geometry",
            contact_email: "ops@example.org",
            node_type: "Service",
          },
          geometry: {
            type: "LineString",
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
        WRITE_TOKEN
      );

      assert.strictEqual(response.status, 400);
      const payload = await response.json();
      assert.match(payload.error, /Only Point geometries are supported/i);
    } finally {
      await context.cleanup();
    }
  });

  await t.test("serves registered nodes and updates heartbeat", async () => {
    const context = await startRegistryProcess({ port: allocatePort() });

    try {
      const createResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Heartbeat Node",
            contact_email: "ops@example.org",
            node_type: "Service",
            languages: ["English"],
          },
          geometry: {
            type: "Point",
            coordinates: [10, 10],
          },
        },
        WRITE_TOKEN
      );
      assert.strictEqual(createResponse.status, 201);
      const createdBody = await createResponse.json();
      const nodeId = createdBody.properties.id;

      const { response: getResponse, json: getJsonBody } = await getJson(
        `${context.baseUrl}/api/nodes/${nodeId}`
      );
      assert.strictEqual(getResponse.status, 200);
      assert.strictEqual(getJsonBody.properties.node_name, "Heartbeat Node");

      const heartbeatResponse = await putJson(
        `${context.baseUrl}/api/nodes/${nodeId}/ping`,
        { last_seen: "2025-01-01T00:00:00Z" },
        WRITE_TOKEN
      );
      assert.strictEqual(heartbeatResponse.status, 200);
      const heartbeatBody = await heartbeatResponse.json();
      assert.strictEqual(
        heartbeatBody.properties.last_seen,
        "2025-01-01T00:00:00.000Z"
      );

      const { json: afterPing } = await getJson(
        `${context.baseUrl}/api/nodes/${nodeId}`
      );
      assert.strictEqual(
        afterPing.properties.last_seen,
        "2025-01-01T00:00:00.000Z"
      );
    } finally {
      await context.cleanup();
    }
  });

  await t.test("rejects forbidden property updates during heartbeat", async () => {
    const context = await startRegistryProcess({ port: allocatePort() });

    try {
      const createResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Immutable Node",
            contact_email: "ops@example.org",
            node_type: "Service",
          },
          geometry: {
            type: "Point",
            coordinates: [10, 10],
          },
        },
        WRITE_TOKEN
      );
      assert.strictEqual(createResponse.status, 201);

      const forbiddenResponse = await putJson(
        `${context.baseUrl}/api/nodes/immutable-node/ping`,
        {
          last_seen: new Date().toISOString(),
          properties: {
            id: "new-id",
          },
        },
        WRITE_TOKEN
      );

      assert.strictEqual(forbiddenResponse.status, 400);
      const body = await forbiddenResponse.json();
      assert.match(body.error, /may not be modified/i);
    } finally {
      await context.cleanup();
    }
  });

  await t.test("exposes registry metrics", async () => {
    const context = await startRegistryProcess({ port: allocatePort() });

    try {
      const metricsBefore = await getJson(
        `${context.baseUrl}/api/metrics`
      );
      assert.strictEqual(metricsBefore.response.status, 200);
      assert.strictEqual(metricsBefore.json.registrations_total, 0);
      assert.strictEqual(metricsBefore.json.nodes_total, 0);

      const createResponse = await postJson(
        `${context.baseUrl}/api/nodes`,
        {
          type: "Feature",
          properties: {
            node_name: "Metrics Node",
            contact_email: "ops@example.org",
            node_type: "Service",
          },
          geometry: {
            type: "Point",
            coordinates: [10, 10],
          },
        },
        WRITE_TOKEN
      );
      assert.strictEqual(createResponse.status, 201);
      const createdBody = await createResponse.json();
      const nodeId = createdBody.properties.id;

      const metricsAfterCreate = await getJson(
        `${context.baseUrl}/api/metrics`
      );
      assert.strictEqual(metricsAfterCreate.json.registrations_total, 1);
      assert.strictEqual(metricsAfterCreate.json.nodes_total, 1);
      assert.ok(
        metricsAfterCreate.json.last_registration_at,
        "last_registration_at should be recorded"
      );

      const heartbeatResponse = await putJson(
        `${context.baseUrl}/api/nodes/${nodeId}/ping`,
        { last_seen: new Date().toISOString() },
        WRITE_TOKEN
      );
      assert.strictEqual(heartbeatResponse.status, 200);

      const metricsAfterHeartbeat = await getJson(
        `${context.baseUrl}/api/metrics`
      );
      assert.strictEqual(metricsAfterHeartbeat.json.heartbeats_total, 1);
      assert.ok(metricsAfterHeartbeat.json.last_heartbeat_at);
      assert.strictEqual(metricsAfterHeartbeat.json.nodes_total, 1);

      const deleteResponse = await deleteRequest(
        `${context.baseUrl}/api/nodes/${nodeId}`,
        WRITE_TOKEN
      );
      assert.strictEqual(deleteResponse.status, 204);

      const metricsAfterDelete = await getJson(
        `${context.baseUrl}/api/metrics`
      );
      assert.strictEqual(metricsAfterDelete.json.deletions_total, 1);
      assert.ok(metricsAfterDelete.json.last_deletion_at);
      assert.strictEqual(metricsAfterDelete.json.nodes_total, 0);
      assert.strictEqual(
        metricsAfterDelete.json.nodes_offline,
        0,
        "no offline nodes after deletion"
      );
    } finally {
      await context.cleanup();
    }
  });
});

test("preserves a Japanese node name split across HTTP chunks after restart", { timeout: 10_000 }, async (t) => {
  const storage = await mkdtemp(path.join(tmpdir(), "agrinet-utf8-test-"));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const env = { REGISTRY_DATA_FILE: path.join(storage, "nodes.json") };
  const start = () => startRegistryProcess({ port: allocatePort(), env });
  const nodeName = "東京";
  const payload = Buffer.from(JSON.stringify({
    type: "Feature",
    properties: { id: "tokyo", node_name: nodeName, node_type: "Service" },
    geometry: { type: "Point", coordinates: [139.69, 35.68] },
  }));
  const splitAt = payload.indexOf(Buffer.from(nodeName)) + 1;

  const context = await start();
  try {
    const req = request(`${context.baseUrl}/api/nodes`, {
      method: "POST",
      signal: t.signal,
      headers: {
        "Content-Type": "application/json",
        "Transfer-Encoding": "chunked",
        Authorization: `Bearer ${WRITE_TOKEN}`,
      },
    });
    const response = once(req, "response");
    req.write(payload.subarray(0, splitAt));
    req.end(payload.subarray(splitAt));
    const [registered] = await response;
    assert.equal(registered.statusCode, 201);
    const chunks = [];
    for await (const chunk of registered) {
      chunks.push(chunk);
    }
    const node = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(node.properties.node_name, nodeName);

    const beforeRestart = await getJson(`${context.baseUrl}/api/nodes/tokyo`);
    assert.equal(beforeRestart.response.status, 200);
    assert.equal(beforeRestart.json.properties.node_name, nodeName);
  } finally {
    await context.cleanup();
  }

  const restarted = await start();
  t.after(() => restarted.cleanup());
  const afterRestart = await getJson(`${restarted.baseUrl}/api/nodes/tokyo`);
  assert.equal(afterRestart.response.status, 200);
  assert.equal(afterRestart.json.properties.node_name, nodeName);
});

// JSON has no literal for Infinity, but a number this large parses to it.
const INFINITE_NUMBER = "1e999";

const INVALID_COORDINATES = [
  ["null longitude", "[null, 10]"],
  ["null latitude", "[10, null]"],
  ["empty longitude", '["", 10]'],
  ["blank latitude", '[10, "  "]'],
  ["boolean longitude", "[true, 10]"],
  ["boolean latitude", "[10, false]"],
  ["nested array longitude", "[[10], 10]"],
  ["text longitude", '["east", 10]'],
  ["infinite longitude", `[${INFINITE_NUMBER}, 10]`],
  ["infinite latitude text", '[10, "-Infinity"]'],
  ["longitude above 180", "[180.0001, 10]"],
  ["longitude below -180", "[-999, 10]"],
  ["latitude above 90", "[10, 90.0001]"],
  ["latitude below -90", '[10, "-91"]'],
];

async function sendRaw(method, url, body) {
  return fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${WRITE_TOKEN}`,
    },
    body,
  });
}

test("rejects unusable coordinates without changing the registry", { timeout: 30_000 }, async (t) => {
  const storage = await mkdtemp(path.join(tmpdir(), "agrinet-coordinates-test-"));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const dataFile = path.join(storage, "nodes.json");
  const context = await startRegistryProcess({
    port: allocatePort(),
    env: { REGISTRY_DATA_FILE: dataFile },
  });
  t.after(() => context.cleanup());

  const nodesUrl = `${context.baseUrl}/api/nodes`;
  const registered = await postJson(nodesUrl, {
    type: "Feature",
    properties: { id: "existing", node_name: "Existing Node" },
    geometry: { type: "Point", coordinates: [36.82, -1.29] },
  }, WRITE_TOKEN);
  assert.equal(registered.status, 201);
  const savedBefore = await readFile(dataFile, "utf8");
  const servedBefore = (await getJson(nodesUrl)).json;

  for (const [label, coordinates] of INVALID_COORDINATES) {
    const geometry = `{"type":"Point","coordinates":${coordinates}}`;
    const attempts = [
      ["registration", "POST", nodesUrl,
        `{"type":"Feature","properties":{"node_name":"Mistaken Node"},"geometry":${geometry}}`],
      ["heartbeat", "PUT", `${nodesUrl}/existing/ping`, `{"geometry":${geometry}}`],
    ];
    for (const [endpoint, method, url, body] of attempts) {
      await t.test(`${endpoint} with ${label}`, async () => {
        const response = await sendRaw(method, url, body);
        assert.equal(response.status, 400);
        assert.match((await response.json()).error, /longitude|latitude/i);
        assert.equal(await readFile(dataFile, "utf8"), savedBefore);
        assert.deepEqual((await getJson(nodesUrl)).json, servedBefore);
      });
    }
  }
});

test("accepts coordinates at the exact limits and as numeric strings", async (t) => {
  const context = await startRegistryProcess({ port: allocatePort() });
  t.after(() => context.cleanup());
  const nodesUrl = `${context.baseUrl}/api/nodes`;

  const cases = [
    [[180, 90], [180, 90]],
    [[-180, -90], [-180, -90]],
    [[0, 0], [0, 0]],
    [["36.82", " -1.29 "], [36.82, -1.29]],
  ];
  for (const [index, [sent, stored]] of cases.entries()) {
    const id = `limit-${index}`;
    const geometry = { type: "Point", coordinates: sent };
    const created = await postJson(nodesUrl, {
      type: "Feature",
      properties: { id, node_name: id },
      geometry,
    }, WRITE_TOKEN);
    assert.equal(created.status, 201);
    assert.deepEqual((await created.json()).geometry.coordinates, stored);

    const pinged = await putJson(`${nodesUrl}/${id}/ping`, { geometry }, WRITE_TOKEN);
    assert.equal(pinged.status, 200);
    assert.deepEqual((await pinged.json()).geometry.coordinates, stored);
  }
});

test("keeps an already stored out-of-range node until it is corrected", async (t) => {
  const storage = await mkdtemp(path.join(tmpdir(), "agrinet-stored-node-test-"));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const dataFile = path.join(storage, "nodes.json");
  await writeFile(dataFile, JSON.stringify({
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: { id: "misplaced", node_name: "Misplaced Node" },
      geometry: { type: "Point", coordinates: [999, 10] },
    }],
  }));
  const context = await startRegistryProcess({
    port: allocatePort(),
    env: { REGISTRY_DATA_FILE: dataFile },
  });
  t.after(() => context.cleanup());

  const nodeUrl = `${context.baseUrl}/api/nodes/misplaced`;
  const heartbeat = await putJson(`${nodeUrl}/ping`, {}, WRITE_TOKEN);
  assert.equal(heartbeat.status, 200);
  const saved = JSON.parse(await readFile(dataFile, "utf8"));
  assert.deepEqual(saved.features.map((node) => node.geometry.coordinates), [[999, 10]]);

  const corrected = await putJson(`${nodeUrl}/ping`, {
    geometry: { type: "Point", coordinates: [99, 10] },
  }, WRITE_TOKEN);
  assert.equal(corrected.status, 200);
  assert.deepEqual((await getJson(nodeUrl)).json.geometry.coordinates, [99, 10]);
});
