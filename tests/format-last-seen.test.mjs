import assert from "node:assert/strict";
import test from "node:test";

import { formatLastSeen } from "../src/utils/formatLastSeen.mjs";

test("shows the missing-value marker for malformed timestamps", () => {
  assert.equal(formatLastSeen("not-a-timestamp"), "—");
});

test("shows the missing-value marker for missing timestamps", () => {
  for (const value of [undefined, null, ""]) {
    assert.equal(formatLastSeen(value), "—");
  }
});

test("formats a valid timestamp in the visitor's locale", () => {
  const expected = new Date(Date.UTC(2026, 10, 30, 12, 34, 56)).toLocaleString();
  assert.equal(formatLastSeen("2026-11-30T12:34:56.000Z"), expected);
});
