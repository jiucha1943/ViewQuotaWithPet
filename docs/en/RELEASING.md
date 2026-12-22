# Release process

[简体中文](../RELEASING.md) | **English**

The source version is 0.7.6 (unreleased); the public app remains 0.7.2 and browser extension 0.1.5, with independently maintained versions. The first public version was v0.6.0. The package-generation skill is not included in distributions.

## Current release status

The latest release is [v0.7.2](https://github.com/jiucha1943/ViewQuotaWithPet/releases/tag/v0.7.2), dated 2026-12-06. It includes the EXE with pet-window recovery and portable launch-at-sign-in fixes, standalone extension 0.1.5 ZIP, and SHA256SUMS.txt. Reuse the original v0.7.0 extension ZIP without byte changes, moving old tags, or replacing old assets. The app passed 121 automated tests and final portable checks: 31 Chinese and four each for English and Korean. All 75 application files and 10 extension files match release source byte for byte. Confirm the target commit's [Windows checks](https://github.com/jiucha1943/ViewQuotaWithPet/actions/workflows/ci.yml) succeed before publishing.

The first public release, [v0.6.0](https://github.com/jiucha1943/ViewQuotaWithPet/releases/tag/v0.6.0), was published to `jiucha1943/ViewQuotaWithPet` on 2026-12-02. The wrap-up, continuation, and first-run correction records below retain historical states in chronological order. Statements such as “not yet pushed” and “repository not yet provided” apply only to those record times, not the current published status.

The first-release v0.6.0 tag points to commit `44f86c71790405dac0b2f9551b528f5320189502`. Its [Windows checks](https://github.com/jiucha1943/ViewQuotaWithPet/actions/runs/46824129377) completed successfully. Later releases do not modify that tag or its assets.

Use the process below for future releases, updating version, target commit, and attachments for that release. Do not recreate or move the already public v0.6.0 tag.

## Local preparation and validation

1. Update README, CHANGELOG, usage instructions, artwork provenance, and third-party notices. Retain upstream copyrights and full licenses. Built-in Moonstar is MIT by author authorization; brand marks are listed separately.
2. Inspect Git changes, candidate files, and history. Exclude sign-in data, pairing secrets, the old repository, reference directories, dependencies, logs, and build output. Confirm commit authorship information is suitable for publication.
3. In a separate directory, run `npm ci` from the source intended for the release, then `npm test`, `npm run test:native`, and `npm run smoke`. Do not copy the original `node_modules` or actual account configuration.
4. For optional validation of the user-provided real nine-row package, set `VIEWQUOTA_IMPORT_FIXTURE`. This currently supplies the Nappy Owl acceptance scenario; do not add the artwork to the source repository. Without it, report that scenario as skipped rather than passed. Synthetic generic/v3 package tests still run.
5. From the same source, run `npm run pack`, `node scripts/verify-package.js <win-unpacked-directory>`, then `npm run dist`. Use electron-builder's `directories.output` option for versioned output.
6. Set `VIEWQUOTA_SMOKE_EXE` to the final portable build and run `npm run smoke`. Preserve initial, language-switching, and optional restart reports, with passes and skips recorded separately.

GitHub Actions Windows checks run without real accounts. The workflow has repository-read permissions only; it does not push tags or publish releases. Observe the first hosted run separately: a local pass does not establish the remote result.

When releasing a version with query logging, check that both documentation languages point to **Settings → General → Query logs** and place **Apply query settings** to the right of the random-offset input on Usage. Use the isolated UI flow to verify the switch, clear confirmation, and saving interval/offset together. Do not rewrite the historical public 0.6.0 notes as though that release included logging.

## Release attachments

- `ViewQuotaWithPet-0.7.2.exe`: Windows x64 portable app, including applicable licenses and the extension directory. Rename electron-builder's default filename containing spaces to this name before upload, avoiding mismatches when GitHub replaces spaces.
- `ViewQuotaWithPet-Gemini-Bridge-0.1.5.zip`: standalone extension ZIP, with `manifest.json`, licenses, and third-party notices at its root. Users extract it to a stable directory and load it unpacked.
- `SHA256SUMS.txt`: SHA-256 values generated for these attachments after final packaging.

Put EXE/ZIP assets on GitHub Releases, not in source commits. GitHub generates source archives for the tag. See the current [v0.7.2 notes](releases/v0.7.2.md) and their Chinese counterpart. Validation counts must agree with the final report.

Example checksum command:

```powershell
Get-FileHash -Algorithm SHA256 '.\ViewQuotaWithPet-0.7.2.exe'
```

## Committing and remote publication

After local preparation, review the final diff and commit. Create the release's new version tag only when source and validation agree and nothing is omitted. Do not tag an older development commit or move an already public version tag.

For a new GitHub repository, create it empty, configure the remote, push the branch/tag, then create a Release with notes and final assets. Confirm the target repository, visibility, tag, and public content before upload. Local preparation does not automatically perform these operations.

After the first download, verify asset hashes, execution, and unpacked-extension installation before making the draft public. If a published app changes later, release a new version rather than silently replacing same-named assets.

## Historical record: 2026-12-02 wrap-up

Completed README, the AI-development statement, CHANGELOG, first-release notes draft, simulated previews, read-only Windows CI configuration, and the author's Moonstar MIT authorization. The skill was excluded from the first release. Original atlases and clip timing were unchanged; provenance retained separate original/current file hashes.

Ran `npm ci` from source in an independent directory outside the project, verifying no inherited Electron dependency from the original working directory. The final lockfile changed only build dependency `cross-spawn` from 7.0.6 to fixed version 7.1.2. All 103 tests and 30 native rendering checks passed. The clean-source default flow passed 28 interface checks and four checks each for English and Korean, explicitly skipping one external Nappy Owl scenario. The final portable build additionally used the author's ZIP and passed 29 interface checks, three real restart checks, and four checks per additional language. All used isolated configuration and simulated quotas.

Final output was under `artifacts/0.6.0-first-release`: EXE, standalone extension ZIP, `SHA256SUMS.txt`, `RELEASE_NOTES.md`, and `validation.json`. Checked 72 application files and 10 extension source files byte for byte against package contents; asset SHA-256 values were rechecked. Production `npm audit` reported zero issues. The build toolchain retained six related moderate minimatch findings (`GHSA-g3hv-75wg-m249`), without forced cross-major overrides or shipping build dependencies in the runtime. GitHub CI had not yet run at this record's time.

A common-secret-pattern scan found no matches in the then-126 candidate files or 284 text blobs in existing history. This was not a complete security audit. Local documentation links passed.

At the author's request to wrap up because the computer battery was running low, preparation changes were still uncommitted, with no version tag, remote binding, push, or public release. Continuation was to review the final diff, validate the standalone extension ZIP structure/content, commit preparation, tag the correct commit as v0.6.0, obtain the target repository, then push and publish. The existing earlier commit `a3e0605` remained unchanged at that time.

## Historical record: 2026-12-02 continuation review

Rechecked SHA-256 values for both release assets. The standalone extension ZIP contained 10 extension files matching source byte for byte, plus `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `README.txt`. `manifest.json` was at the root, version 0.1.3. All CRC checks passed, with no duplicate or out-of-bounds paths. The independent report was saved as `extension-validation.json` in the release output directory.

This record and first-release preparation were saved in a separate local commit, tagged v0.6.0; Git determines the actual identifier. At this point the author had not yet provided the GitHub repository, and the record did not establish a push or public release. Hosted CI results and post-publication download verification remained for the remote-release stage.

## Historical record: corrections from the first GitHub runs

The target repository became `jiucha1943/ViewQuotaWithPet`. The first remote check passed dependency installation, unit tests, and native checks. Smoke tests found that Windows checkout converted `SOURCES.txt` line endings, breaking its provenance hash. `.gitattributes` marked the built-in artwork directory `-text` to preserve checkout bytes. Images, app code, license content, and the already built EXE were unchanged. Attachment names were standardized with hyphens to match checksum entries. The first Release remained a draft during review; before publication, the candidate tag was updated to include this correction.

Shared Windows runners also exposed insufficient native-pipe cold-start waiting: initial C# compilation/window creation could exceed five seconds. First startup now allows 15 seconds; subsequent pipe interactions retain five-second deadlines. Early helper exit reports failure immediately. Functional assertions are unchanged. CI runs for pushes to `main`, pull requests, or manual dispatch; syncing a tag no longer duplicates the same checks.
