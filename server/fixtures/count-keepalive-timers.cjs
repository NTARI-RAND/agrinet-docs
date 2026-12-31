const { writeFileSync } = require("node:fs");

// Tracks the registry's 30-second keepalive intervals. Each change writes the
// number still active to REGISTRY_TEST_KEEPALIVE_TRACE, and every keepalive
// interval runs every REGISTRY_TEST_KEEPALIVE_MS so a test need not wait 30 s.
const KEEPALIVE_INTERVAL_MS = 30_000;
const active = new Set();
const record = () => writeFileSync(process.env.REGISTRY_TEST_KEEPALIVE_TRACE, String(active.size));
const realSetInterval = global.setInterval;
const realClearInterval = global.clearInterval;

global.setInterval = function (callback, delay, ...args) {
  if (delay !== KEEPALIVE_INTERVAL_MS) return realSetInterval(callback, delay, ...args);
  const timer = realSetInterval(callback, Number(process.env.REGISTRY_TEST_KEEPALIVE_MS), ...args);
  active.add(timer);
  record();
  return timer;
};

global.clearInterval = function (timer) {
  if (active.delete(timer)) record();
  return realClearInterval(timer);
};

record();
