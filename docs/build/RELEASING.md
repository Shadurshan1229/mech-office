# Releasing a new version

Installed copies look for a newer version when they start and offer "Update now" (ADR-012).

## Once: the update key

Every update is signed. The app refuses anything signed with another key, so **if the private key is lost, installed copies can never be updated again**. Keep it and its password in a password manager. Never commit it.

1. `npx tauri signer generate -w <folder outside the repo>/mech-office.key`, with a password
2. Put the content of `mech-office.key.pub` in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`. This one is public
3. On GitHub: Settings > Secrets and variables > Actions. Add `TAURI_SIGNING_PRIVATE_KEY` (content of `mech-office.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Send the key from the file, because a pasted copy can be incomplete ("Missing comment in secret key"). In PowerShell: `Get-Content -Raw <path>\mech-office.key | gh secret set TAURI_SIGNING_PRIVATE_KEY`

The repository must be public: installed copies download from its releases page without signing in.

## Every version

1. `npm version <x.y.z> --no-git-tag-version`, write what is new in `CHANGELOG.md` under that number, then commit. The version lives only in `package.json`. The app shows the first 6 list items in its update window, so keep them short and about what people notice
2. If dependencies changed: `npm run notices`, and check that every licence fits ADR-008
3. Do not put `[skip ci]` in the version commit: it also stops the release build. `git tag v<x.y.z>` and `git push origin master v<x.y.z>`. GitHub builds the Windows and macOS installers into a draft release. If no Mac is free ("not acquired by Runner"), run `gh run rerun <id> --failed`
4. Install both from the draft and try them
5. Publish the release. Its text comes from `CHANGELOG.md`. From then on it is offered as an update

## A test version

For trying something on real computers before it is finished (ADR-020). It is public, but only offered to copies where Settings > About > "Get test versions" is on.

1. `npm version 0.5.0-beta.1 --no-git-tag-version`, then `beta.2` and so on. Its text is the section `## 0.5.0` in `CHANGELOG.md`, or one of its own
2. Commit, `git tag v0.5.0-beta.1`, push both as above
3. When both installers are built, the workflow publishes them as a pre-release and copies `latest.json` to the release "test". Never delete that release: the app looks there
4. The final version is a normal release, `0.5.0`. It is higher than its test versions, so everyone gets it

Always use `-beta.<number>`: the workflow and the order of versions depend on it.

## Taking back

Installed copies only update to higher version numbers. To take back a bad release, publish a higher one.
