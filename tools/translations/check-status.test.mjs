import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("reports missing current docs for each configured non-default locale without writing files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "translation-status-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const script = "tools/translations/check-status.mjs";
  const fixtureFiles = {
    "docusaurus.config.js": 'module.exports = { i18n: { defaultLocale: "en", locales: ["en", "fr", "es", "ja"] } };',
    "docs/z-last.md": "# Last",
    "docs/guide/a-first.mdx": "# First",
    "docs/guide/_category_.json": "{}",
    "versioned_docs/version-1.1/legacy.md": "# Legacy",
    "i18n/fr/docusaurus-plugin-content-docs/current/z-last.md": "# Dernier",
    "i18n/fr/docusaurus-plugin-content-docs/current/guide/a-first.mdx": "# Premier",
    "i18n/es/docusaurus-plugin-content-docs/current/z-last.md": "# Último",
    "i18n/es/docusaurus-plugin-content-docs/current/obsolete.md": "# Obsoleto",
    "i18n/es/docusaurus-plugin-content-docs/version-1.1/guide/a-first.mdx": "# Primero",
  };

  for (const [file, contents] of Object.entries(fixtureFiles)) {
    const destination = path.join(root, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, contents);
  }
  await mkdir(path.join(root, "tools/translations"), { recursive: true });
  await copyFile(new URL("./check-status.mjs", import.meta.url), path.join(root, script));
  const entriesBefore = (await readdir(root, { recursive: true })).sort();

  const stdout = execFileSync(process.execPath, [path.join(root, script)], {
    cwd: tmpdir(),
    encoding: "utf8",
  });

  assert.equal(stdout, [
    "fr (0 missing)",
    "es (1 missing)",
    "  guide/a-first.mdx",
    "ja (2 missing)",
    "  guide/a-first.mdx",
    "  z-last.md",
    "",
  ].join("\n"));
  assert.deepEqual((await readdir(root, { recursive: true })).sort(), entriesBefore);
  for (const [file, contents] of Object.entries(fixtureFiles)) {
    assert.equal(await readFile(path.join(root, file), "utf8"), contents);
  }
});
