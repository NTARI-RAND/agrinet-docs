const MAX_RESULTS = 8;

// Ranks documents whose text contains every query term. A match earlier in
// the title ranks higher, and a match outside the title ranks last. Equal
// weights keep index order.
//
// Only the best eight are kept while scanning, so a broad query does not copy
// and sort every matching document just to discard all but eight.
export function rankSearchResults(documents, normalizedQuery) {
  if (!normalizedQuery) {
    return [];
  }

  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const best = [];

  for (const doc of documents) {
    if (!terms.every((term) => doc.searchText.includes(term))) {
      continue;
    }

    const titleIndex = doc.title.toLowerCase().indexOf(terms[0]);
    const weight = titleIndex === -1 ? Number.MAX_SAFE_INTEGER : titleIndex;
    if (best.length === MAX_RESULTS && weight >= best[MAX_RESULTS - 1].weight) {
      continue;
    }

    // Insert after every kept result of equal or lower weight, so ties stay
    // in index order.
    let position = best.length;
    while (position > 0 && best[position - 1].weight > weight) {
      position -= 1;
    }
    best.splice(position, 0, { ...doc, weight });
    if (best.length > MAX_RESULTS) {
      best.pop();
    }
  }

  return best;
}
