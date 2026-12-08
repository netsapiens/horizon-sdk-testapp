# Publishing a remote for Horizon bundle verification

The process, verified end to end on this repo. A partner publishing their own
extension follows the same steps.

Live: <https://netsapiens.github.io/horizon-sdk-testapp/remoteEntry.js>

---

## ⚠️ Bump the version every time the bytes change

Read this before anything else. It is the single rule that, if broken, produces a
failure nothing in the UI explains.

The remote entry URL is **stable** — it does not carry the version — and the
platform pins a SHA-384 of the exact bytes at that URL. So:

- Publishing new bytes **with** a version bump: the admin updates the version
  field, verification re-runs, a new hash is pinned, everything works.
- Publishing new bytes **without** one: nothing re-verifies. The platform keeps
  enforcing the hash of the *previous* bytes against the *new* ones served at the
  same URL. Every host fails the SRI check on next page load and the extension
  simply does not appear — no verdict, no finding, no error an admin can see.

CI refuses to publish changed bundle inputs under an unchanged version, which is
the only thing standing between a forgotten bump and that outcome. Do not work
around it.

**The suite has the same trap, in the other order.** netsapiens-horizon-testing
deploys whatever version its fixture copy of `zones.manifest.json` names. If
that fixture is synced to a new version before Pages serves the new bytes, the
suite pins the new version number to the **old** bytes. Once the real bytes
land, deploying the same number again is refused (a supplied version must be
greater than the current one), and every host fails integrity. That is how 2.1.0
got stuck on core2 on 2026-10-16, and why 2.1.1 exists. So: merge here, wait for
the Pages deploy, and only then merge the suite's fixture sync.

---

## The requirements, and where each is satisfied

| # | Requirement | Where |
|---|---|---|
| 1 | Stable URL, bytes re-verified on change | `output.path: dist` + the CI version guard |
| 2 | CORS on the CDN | GitHub Pages sends `Access-Control-Allow-Origin: *` |
| 3 | Chunk integrity values | `webpack-subresource-integrity` **and** `output.crossOriginLoading: 'anonymous'` |
| 4 | Source maps with `sourcesContent` | `devtool: 'source-map'`, and do **not** set `noSources` |
| 5 | Submit through the API | Automatic — the Registered Apps UI submits on save |
| 6 | Expose the module as `./App` | `exposes: { './App': ... }` — the host requests this exact name |
| 7 | SDK bundled, not shared | never put `@netsapiens/flow-sdk` in webpack `shared` |
| 8 | Build stamp: name, version, author | `webpack.BannerPlugin` writing `/*! flow-app {…} */` into `remoteEntry.js` |
| 9 | API paths written inline | every `api.get/put/…` call takes a literal or template-literal path |
| 10 | Previous releases' chunks stay live | `scripts/carry-forward-chunks.mjs`, run by the Pages workflow |

3, 4, 6, 7, 8 and 9 are checked before publishing (`npm run verify`, and CI).
1 is enforced by the CI version guard. 2 cannot be checked from a local build.
10 happens at deploy time and is described below.

⚠️ **Requirement 6 is not hypothetical.** An earlier version of this app exposed
`'./mod'`, passed every check, and could never render: the host asks the container
for `'./App'` and nothing else. A bundle can be perfectly verified and still be
unloadable.

---

## The build stamp (flow-sdk 0.4)

The platform reads the app's **name, version and author** from a banner at the
top of `remoteEntry.js` when a version is deployed:

```
/*! flow-app {"name":"horizon-sdk-testapp","version":"2.3.0","author":"NetSapiens"} */
```

`webpack.config.js` builds it from `package.json` and refuses to build if any of
the three is missing. The banner is inside the bytes the integrity pin covers, so
the version the platform records is the version that was built: nobody types it
into Registered Apps.

⚠️ **The plugin's `stage` is load-bearing.** It must be
`PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE + 1`:

- at BannerPlugin's default stage the minifier then extracts every `/*!` comment
  into `remoteEntry.js.LICENSE.txt`, the entry ships without a stamp, and
  `npm run verify` reports `app-manifest`;
- at `SUMMARIZE` the banner survives but is written after the source map, so
  every mapped line is off by one and positional attribution of a finding points
  at the wrong source line.

Without a stamp the platform keeps its own number for the version and records no
author. It warns today and becomes a requirement in a later release.

---

## API paths are declared by the build

The platform derives the API collections a version may reach from the paths at
its `api.get` / `api.put` / … call sites. Only paths it can read count:

```js
ctx.api.get(`/domains/${domain}/users/${ext}`)   // declares /domains/*/users/*
const path = '/domains/' + domain + '/users/' + ext;
ctx.api.get(path)                                // declares nothing: api-path-not-literal
```

Write the path at the call, with placeholders only where an id goes.
`src/integration/streams.js` repeats its path three times for this reason. Scope
enforcement is warn-first: the host logs a `[flow-sdk]` line for a call outside
the declared resources. Once the platform's `api_scope_enforcement` setting is
switched to enforce, the proxy refuses that call. A host with the flow-sdk 0.4 changes also refuses
outright any path carrying a query string or fragment.

---

## Keeping the previous releases' chunks

`actions/deploy-pages` replaces the whole site, so a release deletes every file
it does not ship. `remoteEntry.js` is meant to be replaced, but a session that
loaded the old entry still lazy-loads chunks under the **old** hashed names, the
first time it needs `heavy.js` or a shared-module fallback. If those files are
gone the load 404s, and that session breaks until a reload.

Each deploy therefore publishes `release-files.json`, which lists the hashed
chunks of this release and the two before it. Before uploading, the workflow
runs `scripts/carry-forward-chunks.mjs`, which:

1. reads the live `release-files.json`. If there isn't one, it is the first
   deploy under this scheme and nothing is carried;
2. downloads each listed chunk that `dist/` does not already have. It adds
   files and never overwrites one: an overwrite would publish old bytes under a
   name the new entry pins;
3. writes the new list.

It runs after `npm run verify`, so carried files are never judged as part of
this build. Source maps are not carried. The platform reads them only from the
release being deployed.

---

## Why the URL is stable, and what that costs

Earlier revisions published to `dist/v<version>/` on a `gh-pages` branch with
`keep_files: true`, plus a guard that compared bytes to refuse overwriting a
published version. All of that existed to keep previously published versions
resolving forever, which is what an immutable-URL scheme requires.

It was dropped deliberately. It meant an admin hand-editing the remote entry URL
in the portal on every single release — a manual step, on a security-relevant
field, one typo away from an outage. That was not hypothetical either: a trailing
comma survived a copy-paste and the bundle came back `rejected` with
`fetch-failed`.

The cost of a stable URL is an exposure window: from the moment new bytes go live
until the new version is submitted and promoted, hosts holding the old pin fail
their SRI check. That is accepted because:

- releases happen in maintenance windows;
- already-loaded sessions never re-fetch their bundles, so only someone starting a
  fresh session inside the window is affected;
- the failure is benign — the loader logs and renders nothing, so the extension is
  absent for that session and a reload after promotion fixes it.

Note the window is bounded by how long verification takes, and verification
fetches the remote entry, every chunk and every source map. `max_fetch_seconds`
(default 60) applies **per fetch, not in total**, so a slow CDN stretches it.

A partner who wants the old guarantees can still publish to versioned paths — the
platform only ever fetches the URL it is given, so either model works. They then
own the URL update on every release.

---

## One-time setup

1. **Create the repo** (public — Pages needs it unless the org plan allows private Pages):
   ```bash
   gh repo create <org>/<name> --public --source=. --remote=origin
   git push -u origin main
   ```
2. **Set Pages to deploy from GitHub Actions** (not from a branch):
   ```bash
   gh api repos/<org>/<name>/pages -X PUT -f "build_type=workflow"
   ```
   Or Settings → Pages → Source: *GitHub Actions*.
3. **Push to `main`.** The workflow builds, verifies, guards the version, deploys.

---

## Releasing

```bash
npm version 1.0.4 --no-git-tag-version
git commit -am "release: v1.0.4"
git push origin main
```

Then in Horizon → Registered Apps, update the app's **version** field to match and
save. Submission is automatic; the URL never changes, so that field is left alone.

---

## Local checks before pushing

```bash
npm run build
npm run verify
```

`npm run verify` runs `flow-verify-bundle`, the checker shipped in
`@netsapiens/flow-sdk`, so it needs no path outside this repo. It runs the same
rule table as the platform's analyser.

Expect two `note` lines on a clean build: `raw-web-storage`, pointing inside
`loglevel`, and `react-internals`, pointing inside React. Both are in
`node_modules`, not this app's code, and both are monitored rules: recorded on
the verdict, not applied to it. Since flow-sdk 0.4.0 the SDK itself raises none;
a note pointing into `@netsapiens/flow-sdk` means an older SDK is installed. One `warn` is also
expected, `undeclared-files` for `main.<hash>.js`, the entry that breaks the
integrity cycle (see `webpack.config.js`). The platform never fetches that file.

To check against an SDK branch that is not published yet, pack it and install
the tarball without saving it:

```bash
(cd ../netsapiens-monorepo/packages/flow-sdk && pnpm run build && npm pack --pack-destination /tmp)
npm install --no-save /tmp/netsapiens-flow-sdk-<version>.tgz
npm run build && npm run verify
```

---

## Verified on this repo

| Check | Result |
|---|---|
| Bundle serves over HTTPS | `HTTP 200`, `content-type: application/javascript` |
| CORS | `access-control-allow-origin: *` |
| Chunk integrity values in `remoteEntry.js` | 4 present |
| Source maps carry `sourcesContent` | all maps populated |
| Platform hash matches local bytes | identical, across separate builds and a rebuilt analyser |
| **Platform verdict** (real analyser, live bytes) | **`approved`**, then **`flagged`** on `size-delta` once the SDK was bundled — both promote and load |

---

## Then submit

The Pages workflow submits automatically once its credentials are configured; see
[Deploying to the platform from CI](README.md#deploying-to-the-platform-from-ci).
Otherwise press **Deploy** in Registered Apps. The API form the workflow uses is
`POST /ns-api/v2/ui-extensions/registry/<id>/deploy` with an empty `{}` body; the
older form below predates the `/registry` routes:

```bash
curl -X POST "https://<portal>/ns-api/v2/ui-extensions/<id>/versions" \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"version":"1.0.4",
       "remote_entry_url":"https://netsapiens.github.io/horizon-sdk-testapp/remoteEntry.js"}'
```

The origin must be on the platform's `approved_cdn_origins` allowlist —
`*.github.io` is **not** seeded by default and has to be added deliberately.

Do not send an `integrity_hash`. The platform computes it from the bytes it
fetched; a caller-supplied value is ignored.
