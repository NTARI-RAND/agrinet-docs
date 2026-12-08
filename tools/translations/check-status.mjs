#!/usr/bin/env node
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import config from "../../docusaurus.config.js";

function documentPaths(directory, allowMissing = false) {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (allowMissing && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  return entries.flatMap((entry) => {
    if (entry.isDirectory()) {
      return documentPaths(path.join(directory, entry.name))
        .map((child) => `${entry.name}/${child}`);
    }
    return entry.isFile() && /\.mdx?$/.test(entry.name) ? [entry.name] : [];
  });
}

const root = fileURLToPath(new URL("../../", import.meta.url));
const sourcePaths = documentPaths(path.join(root, "docs")).sort();
const { defaultLocale, locales } = config.i18n;

for (const locale of locales.filter((code) => code !== defaultLocale)) {
  const translatedRoot = path.join(root, "i18n", locale, "docusaurus-plugin-content-docs", "current");
  const translatedPaths = new Set(documentPaths(translatedRoot, true));
  const missingPaths = sourcePaths.filter((file) => !translatedPaths.has(file));

  console.log(`${locale} (${missingPaths.length} missing)`);
  for (const file of missingPaths) {
    console.log(`  ${file}`);
  }
}
