# horizon-sdk-testapp

A deliberately minimal Module Federation remote, used to validate the Flow
**bundle-verification build contract** without the noise of a full application,
to check `sdk.streams` end to end, and to round-trip `sdk.sendNotification`. Built on `@netsapiens/flow-sdk`.

It exists because the reference demo is too large to reason about when something
goes wrong: it has React, MUI, four shared dependencies and a standalone page, so
a build failure has many possible causes. This app has one shared dependency and
one async chunk — the minimum that reproduces the mechanics that matter — so a
failure here has exactly one explanation.

That property already paid for itself once. A confident root-cause analysis of an
integrity build failure ("shared-module fallback chunks break the SRI plugin") was
**wrong**, and this app is what disproved it: it compiled cleanly in every
configuration that theory predicted would fail. The real cause turned out to be
specific to one package. A test bed that behaves correctly when you expect
breakage is evidence, not a dead end.

## Usage

```bash
npm install
npm run build                 # emits dist/
npm run verify                # runs the platform's own preflight checks
```

`npm run verify` invokes `flow-verify-bundle` from `@netsapiens/flow-sdk` —
the same checks the platform runs when a version is submitted, so a pass here
means a pass there.

The build writes the flow-sdk 0.4 **build stamp** into `remoteEntry.js`, and the
Pages workflow keeps the previous two releases' chunks live. Both are described
in [PUBLISHING.md](PUBLISHING.md).

## The flow-sdk 0.4.2 surfaces

Flow 46.0 and flow-sdk 0.4.2 added surfaces an app can contribute to. The test
app covers each, from `src/integration/v042.js` (inline literals, which the
platform's analyser reads) and the matching manifest sections:

| Surface | Where it shows | Test id |
| --- | --- | --- |
| Comms rail tab (`comm-rail-tabs`) | The rail, after Meet, on every page; shows the current call or `none` (`data-call`) | `sdk-testapp-tab-rail` |
| Console tab (`attendant-console-tabs`) | The rail's Console mode, beside Call queues | `sdk-testapp-tab-console` |
| Edit panel tab (`form-tabs`, `site`) | Edit site, after Basic. Ticking "Refuse the next save" makes Save refuse with "Test App refused this save" (`onValidate`) and leaving ask to discard (`isDirty`) | `sdk-testapp-tab-site`, `sdk-testapp-tab-site-refuse` |
| A page group of the app's own | Apps › SDK Test App group › Nested page (`/apps/sdk-testapp-group/nested`) | `sdk-testapp-page-group` |
| A page in Flow's own group | A domain's Call center (`/manage/<domain>/call-center/sdk-testapp`) | `sdk-testapp-page-native-group` |
| Dashboard widget | Add it from Customize on the Manage or domain dashboard; shows whether it got `context.api` | `sdk-testapp-widget-dashboard`, `sdk-testapp-widget-dashboard-api` |
| Detail table column (`user-phones-columns`) | A user's detail page, Phones | `sdk-testapp-col-testapp-phones-marker` |
| Side panel footer | The header action's panel: a Close in the pinned footer | `sdk-testapp-panel-close` |
| Row action menu label | The ★ row action, when it lands in the row's ⋮, reads "Test App" | `sdk-testapp-ext-row-action` |

On a Flow before 46.0 these are ignored and the rest of the app works as before.

## The SRI tamper test

Proves the browser _enforces_ chunk integrity rather than merely that webpack
emitted the values.

```bash
npm run build
npm run harness               # portal on :4101, CDN on :4102
```

Then open <http://localhost:4101>. Two origins deliberately: SRI's `crossorigin`
requirement only bites cross-origin, so a same-origin test would prove less than
the real deployment. The portal computes the `remoteEntry` pin **once at startup
and caches it**, mirroring the API hashing at submission time — so bytes can then
change on disk while the pin stays fixed, which is precisely the attack.

To tamper:

```bash
# Append a byte to a chunk that carries an integrity value, then reload the page.
printf '\n//tampered\n' >> dist/<chunk>.js
```

Expected: `remoteEntry.js` still executes (its own pin still matches) while the
**chunk is refused** — which is the transitive claim the whole design rests on.
Tampering `remoteEntry.js` instead refuses the script outright and leaves no
container global.

Note the failure surfaces to the page as a bare `script error event`: the browser
gives no way to distinguish an integrity failure from a network failure, which is
why the host does a deliberate fetch-and-hash on the error path.

## The streams bench

The `/apps/sdk-testapp` page carries a live-data bench, driven by the `streams`
section of `src/integration/zones.manifest.json`:

1. **SDK checks** — the bundle was built against the Flow SDK version the manifest
   names (`sdkVersion`, 0.4.2), every `sdk.streams` method of the 0.3.x contract
   is present, `sdk.sendNotification` is there, and the 0.2.x stream API is gone.
2. **Subscribe** opens seven streams covering every grant a normal user can hold:
   presence, own user record, device registration, own extension's calls, own
   softphone, notifications, and domain queue stats. Each row shows its status
   (`pending` → `live`, or `refused` with the reason) and counts the events it
   receives.
3. **Trigger an update** writes a marker into the signed-in user's own status
   message and puts the original back, so the presence and own-user rows receive
   data without anyone having to make a call. Calls and softphone rows count
   when you place a call.
4. **Unsubscribe** closes every handle. The rows report closed; whether the host
   really let go is shown on the host's **SDK Diagnostics** page, which lists
   every live stream subscription by app — this app's rows must disappear. (The
   SDK drops anything delivered to a closed handle, so the app alone cannot see
   a leak.)

Leaving the page closes anything still open.

Rows carry `data-state`, `data-events`, `data-open` and `data-closed` for the
Playwright suite, plus `data-reason` and `data-message` once a stream is refused
(the reason is one of `not-granted`, `scope`, `no-source` or `invalid`; the
message is the host's own text). Each row's status cell is `<row testId>-status`. `refused` is a correct result where the user's scope or the
app's approved grants do not allow a stream — a Basic User is refused domain
queue stats.

The app only gets the grants the platform derived from its bundle when it was
submitted, so register a new version after changing which streams it opens.

## The notifications panel

The `/home/sdk-testapp` page carries the `sdk.sendNotification` round trip,
driven by the `notifications` section of the manifest:

1. **Send** raises a real Flow notification for the signed-in user, with the
   title, body, severity, link and optional id from the form. The link defaults
   to `/apps/sdk-testapp`, another page this app registers, so clicking the
   entry in the notification center has somewhere observable to go.
2. **Received** subscribes to `sdk.streams.notifications` while the page is
   open. Each arrival is a row carrying `data-notification-id` (the same id the
   host's bell uses, `notification-center-notification-<id>`), `data-category`
   (`app` for one an app raised), `data-severity`, `data-title` and `data-link`.

It sits on `/home` rather than beside the streams bench on purpose: its feed
holds a subscription for as long as the page is open, and the bench's teardown
check expects the host to hold none for this app after Unsubscribe.

`sdk.sendNotification({ … })` is a plain call in `src/integration/notifications.js`.
The platform finds it in the bundle when a version is submitted; behind a helper
or a computed name it would not be found. Sending is fire-and-forget: if the
host refuses it (the capability switched off in SDK Settings, or a host or
server without app notifications), the browser console says why and
nothing arrives.

## Deploying to the platform from CI

Publishing to Pages is only half a release: until Deploy is called, the platform
keeps enforcing the previous bytes' hash against the new ones at the same URL.
When the credentials below are configured, the Pages workflow calls it
itself: its `platform-deploy` job runs after the Pages deploy on every push to
`main` (and on every manual run), polls `<pages-url>/remoteEntry.js` until it
serves the exact bytes this run built (up to 15 minutes, which covers the Pages
edge cache), then calls Deploy:

```
POST <FLOW_API_BASE_URL>/ns-api/v2/ui-extensions/registry/<FLOW_APP_ID>/deploy
Authorization: Bearer <FLOW_API_TOKEN>
{}
```

Whatever Deploy answers, the job then reads
`GET <FLOW_API_BASE_URL>/ns-api/v2/ui-extensions/registry/<FLOW_APP_ID>` and
**passes only when its `integrity_hash` is this build's sha384**. Deploy is
idempotent by bytes, so a push that shipped nothing new gets `unchanged` with the
pin already matching, and passes as "already deployed"; so do a re-run and a
Deploy someone pressed by hand. On a mismatch (the platform's own fetch hit a
CDN edge still serving the old bytes) it calls Deploy again with backoff for 10
minutes, well under the limit of 10 per minute per extension, then fails. It
also fails at once on a version that was not promoted (`rejected`) and on a 401
or 403.

| Name                | Kind                | Value                                                                                                 |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------- |
| `FLOW_API_TOKEN`    | repository secret   | A Flow **API key** with Reseller scope (see below).                                                   |
| `FLOW_API_BASE_URL` | repository variable | The Flow server origin, e.g. `https://flow.example.com` (no `/ns-api` suffix).                        |
| `FLOW_APP_ID`       | repository variable | Optional. The registry id; defaults to `minimal-remote`, the kebab-case form of the `webpack_module`. |

Make `FLOW_API_TOKEN` an **API key**, not a login access token: a login token
expires after 4 hours, and every later release would then get a 401 after Pages
had already replaced the bytes. Give it Reseller scope and create it with
`allowed-models = horizon_extension_version,horizon_extensions`: Deploy is the
first, the registry read that confirms the pin is the second, and the key can
touch nothing else. If the app is registered platform-global (`reseller='*'`), a
reseller key gets a 403, because `_canManageExtension` refuses resellers on
those: use a Super User key instead.

Without `FLOW_API_TOKEN` or `FLOW_API_BASE_URL` the job skips its steps and
leaves a notice on the run saying what to configure; press **Deploy** by hand
until then. The token is never written to the log.

## What this app is not

Not a reference for partners — that is `flow-sdk-demo` (formerly `horizon-sdk-demo`), which is a realistic
application. This one is a test fixture, and its `shared` block is intentionally
smaller than any real extension's.
