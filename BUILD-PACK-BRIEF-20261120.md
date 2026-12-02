# Pixora build pack 2026-11-20 (Claude Code credit burn, opus)

Work in ~/workspace/pixelset-isolated-build on top of commit 1aa2604. Build all four items, in this order:

1. Gallery store i18n gap: the store cart and checkout dialogs inside public galleries, plus server-returned error messages shown in galleries (e.g. wrong PIN), take the collection language like the rest of the gallery UI (src/lib/gallery-i18n.ts, 8 languages). User content is never translated.
2. CSV volume import: add an optional client email column; when present, imported galleries are assigned to that client (create or match the client by email). Keep the old CSV shape working.
3. Dashboard languages: add Spanish and Portuguese dashboard language switching, following the pattern the gallery i18n uses. Scope: dashboard chrome and primary screens, not every string in the app; note coverage honestly in the result.
4. Lightroom groundwork: verify and harden the existing authenticated upload endpoint and API token flow (Collections > Tools). Add a short in-app help guide for connecting Lightroom. Do NOT attempt the .lrplugin binary itself.

Rules: flock /tmp/pixelset-build.lock around every npm run build; reuse node_modules (no npm install unless unavoidable, then --ignore-scripts); design language UNCHANGED; NO payments wiring; NO live Prodigi; no em dashes in user-facing copy; run the smoke suite after each item; final full build must be green. Commit locally with a clear message (do NOT try to push; push is handled separately). Write the outcome to ~/workspace/pixelset-isolated-build/BUILD-PACK-20261120-RESULT.md: per item BUILT/PARTIAL with evidence, smoke results, the commit hash, and any named blocker. If an item cannot finish, say why in the result file and move to the next item.
