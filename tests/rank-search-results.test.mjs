import assert from "node:assert/strict";
import test from "node:test";

import { rankSearchResults } from "../src/utils/rankSearchResults.mjs";

function doc(id, title, extra = "") {
  return {
    id,
    title,
    description: "",
    permalink: `/docs/${id}`,
    searchText: `${title} ${extra}`.toLowerCase(),
  };
}

// The ranking the search bar used before: weight every match, sort all of
// them, keep eight. The new ranking must return exactly the same results.
function sortAllMatches(documents, normalizedQuery) {
  if (!normalizedQuery) return [];
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  return documents
    .map((entry) => {
      if (!terms.every((term) => entry.searchText.includes(term))) return null;
      const titleIndex = entry.title.toLowerCase().indexOf(terms[0]);
      return {
        ...entry,
        weight: titleIndex === -1 ? Number.MAX_SAFE_INTEGER : titleIndex,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.weight - b.weight)
    .slice(0, 8);
}

test("returns no results for an empty query or no matches", () => {
  const documents = [doc("a", "Agrinet overview")];
  assert.deepEqual(rankSearchResults(documents, ""), []);
  assert.deepEqual(rankSearchResults(documents, "registry"), []);
  assert.deepEqual(rankSearchResults([], "agrinet"), []);
});

test("keeps index order among results with equal weight", () => {
  const documents = Array.from({ length: 12 }, (_, index) =>
    doc(`farm-${index}`, `Farm guide ${index}`),
  );
  assert.deepEqual(
    rankSearchResults(documents, "farm").map((entry) => entry.id),
    ["farm-0", "farm-1", "farm-2", "farm-3", "farm-4", "farm-5", "farm-6", "farm-7"],
  );
});

test("ranks earlier title matches first and body-only matches last", () => {
  const documents = [
    doc("body", "Overview", "market listings"),
    doc("late", "Selling in the market"),
    doc("early", "Market basics"),
  ];
  assert.deepEqual(
    rankSearchResults(documents, "market").map((entry) => entry.id),
    ["early", "late", "body"],
  );
});

test("requires every term and weights by the first term", () => {
  const documents = [
    doc("one", "Registry API", "nodes"),
    doc("both", "Nodes in the registry"),
    doc("other", "Registry setup"),
  ];
  assert.deepEqual(
    rankSearchResults(documents, "registry nodes").map((entry) => entry.id),
    ["one", "both"],
  );
});

test("matches the full sort for many random indexes and queries", () => {
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const words = ["farm", "market", "seed", "node", "registry", "soil", "crop", "map"];
  const pick = () => words[Math.floor(random() * words.length)];
  for (let round = 0; round < 300; round += 1) {
    const documents = Array.from({ length: Math.floor(random() * 40) }, (_, index) =>
      doc(`d${index}`, `${pick()} ${pick()} ${pick()}`, `${pick()} ${pick()}`),
    );
    const query = random() < 0.5 ? pick() : `${pick()} ${pick()}`;
    assert.deepEqual(rankSearchResults(documents, query), sortAllMatches(documents, query));
  }
});
