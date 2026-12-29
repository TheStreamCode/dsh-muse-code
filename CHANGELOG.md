# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.1] - 2026-12-29

### Changed

- The Muse Code OAuth settings page now notes that removing the `meta` provider row under Settings → Models also signs out Muse Code; the reference documents the same behavior.
- Removed the unnecessary `dsh.client.immediately` stage-one prefetch so the client bundle can run under DSH script isolation.
- Added `TRADEMARKS.md` to the npm package so the README link resolves on npm.

## [0.5.0] - 2026-12-28

### Changed

- DSH `0.4.0-rc.1` compatibility: `engines.dsh` is now `^0.4.0-rc.1`. Live model sync keeps contributor ids removed from DSH 0.4's built-in pi-ai catalog when Meta still lists them, and generated model entries match the catalog profile accepted by DSH 0.4.
- Development toolchain moved to TypeScript 7.1.2 with explicit Node type roots; documentation targets DSH 0.4.

## [0.4.4] - 2026-12-20

### Changed

- The README link to the Abyssal Whale theme now points to its scoped npm package (`@thestreamcode/dsh-abyssal-whale`).

## [0.4.3] - 2026-12-20

### Fixed

- The Muse Code OAuth settings page now calls its Host routes with document-relative
  requests, so Desktop's `dsh-app://app` protocol handler attaches the session cookie and
  the Host origin fence accepts the request. Served Web pages keep their own origin.
- Opening `GET /muse-code/login` no longer starts a device flow on load. The page adopts
  a sign-in that is already running or waits for an explicit **Start sign-in**, so a
  prefetch, reload or second tab cannot race a second attempt; a refused second start
  reports `busy` without cancelling the first.
- A reloaded pending sign-in keeps the device code and the Meta verification link; a
  sign-in that settles while its notice is handled no longer stays "Waiting for Meta…",
  and a notice timeout keeps its failure message.
- `MUSE_CODE_ADAPTER=off` now reaches the local adapter, so the loopback proxy stays in
  place while the wire reshuffling is disabled.
- When the local adapter cannot bind a loopback port, a stored loopback `baseURL` is
  replaced with the direct Meta endpoint instead of pointing at a dead port.
- Live catalog sync preserves the installed pi-ai catalog's display names, output
  limits and `max` reasoning effort for Muse Ember, Muse Spark and Muse Wonder, and no
  longer overwrites a display name edited by hand.
- Aborting a request now cancels the adapter's upstream request instead of leaving it
  running after the caller has gone.
- `/muse-login` now includes the verification URL when it cannot open a browser,
  instead of only telling the user to open the page.
- Non-streaming responses also restore aliased tool names in the response's `tools`
  echo, matching the streaming path.

## [0.4.2] - 2026-12-19

### Added

- Original pixel-art cover artwork at the top of the README, featuring the Muse mascot riding the whale (`assets/cover.webp`), included in the npm package.

## [0.4.1] - 2026-12-19

### Changed

- README now follows the sibling plugin layout: an at-a-glance table, a Plugins UI install path for npm, and notes on the on-demand **Versions** update flow.
- Package metadata now declares Node.js 24 or newer and DSH `^0.3.0-rc.4`, sets public publish access, exports the existing 180 px icon, and ships the documentation files referenced from the README.
- CI now tests Node.js 24, matching the supported runtime.

### Security

- The Muse Code sign-in and status routes now accept only the authenticated owner principal and no longer send wildcard CORS headers.

### Fixed

- Documentation no longer says a pay-as-you-go `META_API_KEY` can replace sign-in on the bundle's `muse-code-oauth` route, which resolves `MUSE_CODE_SUB_TOKEN`.

## [0.4.0] - 2026-11-01

### Added

- A **Muse Code OAuth** settings section (id `muse-code-oauth`, order 53) built on the shared
  DSH settings-page design. It shows the live status, the device code, the Meta page link, and a
  `/muse-login` fallback, and keeps the same `POST /muse-code/login`, `GET /muse-code/status`,
  and command behavior.
- `docs/settings-page.md` documents the page states and actions, the provider-row migration, and
  the Host-reachability fallback.

### Changed

- The Settings > Models provider row is labeled `muse-code-oauth` instead of **Muse Code
  (Meta subscription)**. The shipped `meta` route, its models, and its credentials are
  unchanged. Installs that already declared the route keep the stored label, so the next
  provider refresh rewrites the old **Muse Code (Meta subscription)** display name to
  `muse-code-oauth`; a custom display name set through **Edit** is preserved.
- The Client half now injects `@deepseek-ai/dsh-client-ui-settings` instead of the Models
  settings package, because the sign-in surface is a `settings.section`.
- The plugin listing description and the README quick start, features, configuration, and
  troubleshooting now describe the settings page.

### Removed

- The inline sign-in card under Settings > Models.

## [0.3.0] - 2026-10-30

### Added

- Local wire adapter in front of `api.meta.ai`: it aliases client tool names that collide with
  Muse Code builtins, restores them in the response, and normalizes `tool_choice`, reasoning
  effort, the output-token floor and the encrypted-reasoning include. The `meta` route's
  `baseURL` points at the adapter, so subscription requests keep working after Meta's
  2026-10-29 client restriction. The collision set covers the 40 Muse builtin names (goal,
  cron, session and patch families included), and a refusal not covered by it triggers one retry
  with every tool aliased.
- `ADAPTER_CONTRACT.md` pins the wire rules and the measured gate trigger; `ADAPTER_VERSION`
  is the matching code constant.
- `MUSE_CODE_ADAPTER=off` disables the reshaping while keeping the loopback proxy.

### Changed

- The Settings > Models route now carries a loopback `baseURL` that is refreshed on every boot,
  and the catalog sync and sign-in flows are unchanged.

## [0.2.4] - 2026-10-30

### Fixed

- Meta's client restriction is reported as a policy refusal instead of `API key is invalid`;
  signing in again does not remove it.

### Changed

- The sign-in requires the browser OAuth method and never falls back to an API-key prompt.
- The sign-in card, command, and page copy state that model access depends on Meta's subscription
  policy.

## [0.2.3] - 2026-10-26

### Added

- Measured the Meta prompt-cache window: same-key entries still hit after 12 minutes (2673 of
  2800 tokens), a fresh key reports 0, and `prompt_cache_retention: 24h` made no difference in
  that window — so there is no retention knob worth exposing.

### Changed

- **Delete on the Muse Code row now signs out.** The Models page's Delete only unsets the
  user-layer route; the plugin treats that removal as a sign-out and deletes the
  `llm-pi-ai/meta` OAuth record together with the mirrored `MUSE_CODE_SUB_TOKEN` reference,
  instead of leaving a green dot behind for a row that no longer exists. The row is re-declared
  (red dot) on the next refresh or restart.

## [0.2.2] - 2026-10-26

### Added

- Native credential dot on the **Muse Code (Meta subscription)** row: the route names
  `apiKeyEnv: MUSE_CODE_SUB_TOKEN`; the plugin mirrors the OAuth record's minted key into that
  reference (red without a credential, green with one) and re-mints it before Meta's ~24 h
  expiry, because an explicit reference is DSH's highest-priority auth override.
- Documented the Meta prompt-cache behavior (`prompt_cache_key` = DSH session id) and the
  meaning/consequences of the generic **Edit** and **Delete** row actions.

### Fixed

- The live catalog sync no longer mistakes the empty `models` array that the Settings form
  projects for a user-owned catalog, so Muse Wonder keeps being filled into the route.

## [0.2.1] - 2026-10-26

### Added

- Live model catalog sync: the plugin reads the account's chat catalog
  (`GET https://api.meta.ai/v1/models`) with the stored subscription key and declares it on the
  route, so Muse Wonder and future chat models appear in the picker. Non-chat families
  (`muse-image-*`, `muse-voice-*`, `sam-*`) are filtered; the Muse Spark rows keep the shipped
  catalog fidelity; a model list edited by the user is never overwritten.
- Live sign-in status: an exact `GET /muse-code/status` route reports `pending`, `authorized`,
  `failed`, or `idle`.
- The Settings > Models card was rebuilt as a proper panel: title, coloured status dot
  (**Signed in**, **Waiting for Meta…**, **Sign-in failed**), the device code as a monospace
  badge, and separate primary/secondary actions. The card polls the status route and flips to
  **Signed in** without a reload.

### Fixed

- `/muse-login` no longer leaves the chat on "sign-in started": after opening the browser it waits
  for Meta's confirmation (bounded) and answers with the final state or the failure reason.

## [0.2.0] - 2026-10-26

### Changed

- Integrate Muse Code through the `meta` provider that DeepSeek Harness ships, instead of
  inserting a second `@deepseek-ai/dsh-llm-pi-ai` instance. DSH declares every provider catalog
  per instance, so the second instance could not activate
  (`configurable provider "amazon-bedrock" is already declared`) and the `muse-code` route never
  existed.

### Added

- `/muse-login` command that runs the shipped `llm-pi-ai/meta` device-code flow and prints the
  verification URL and user code.
- **Sign in** control under **Settings → Models**, backed by an exact local
  `POST /muse-code/login` route: DSH exposes no Remote method for provider OAuth flows, so the
  Host starts the flow and answers the page with the code and instructions.
- The Host opens the verification page in the default browser for both entry points.
- Automatic declaration of the `meta` route in the `llm-pi-ai` settings section, so the provider
  appears under **Settings → Models** and in the model picker labeled
  **Muse Code (Meta subscription)**.
- Client half that adds the sign-in control and its footer hint under **Settings → Models**.

### Removed

- The hand-written `muse-code` route, its `MUSE_CODE_SUB_TOKEN` credential handling, and the
  bundle's own device-code client. DSH's Meta provider owns the sign-in, the credential record,
  and key renewal.
- The `muse-wonder` model ids: models now follow the catalog DeepSeek Harness advertises for the
  Meta provider (`muse-spark-1.1`, `muse-spark-1.2`, `muse-spark-1.3`, and the `-contributor`
  variants).

### Fixed

- Read the authorization seam's neutral notice (`{ message, url, code }`), not the raw pi-ai
  event shape. The previous reader never recognized the device-code notice, so `/muse-login`
  reported "did not answer in time" while the flow was waiting normally.
- Ship the Client half as a browser classic script (`client/client.js`, outside the TypeScript
  output). The Web UI concatenates client artifacts into plain script bundles, so the `export {}`
  that `tsc` emitted for `lib/client.js` broke the whole bundle with
  `Uncaught SyntaxError: Unexpected token 'export'` and aborted the Web boot.

## [0.1.0] - 2026-10-21

### Added

- Muse Code subscription model route for DeepSeek Harness through a second
  `@deepseek-ai/dsh-llm-pi-ai` instance (`openai-responses`, `https://api.meta.ai/v1`), leaving
  the existing `llm-pi-ai` configuration untouched.
- Native device-code authorization flow that mints the account-bound inference key and stores
  it in the DSH credential store under `MUSE_CODE_SUB_TOKEN`.
- Models `muse-spark-1.3`, `muse-spark-1.2`, `muse-wonder-1.0`, and `muse-wonder-full-1.0` with
  text and image input and reasoning-effort mapping.
- Shared Muse auth contract (`AUTH_CONTRACT.md`) with offline tests for the device flow and the
  plugin wiring.
- Unofficial-use risk notice for Meta subscription credentials (`DISCLAIMER.md`).

[0.1.0]: https://github.com/TheStreamCode/dsh-muse-code/releases/tag/v0.1.0
[0.2.0]: https://github.com/TheStreamCode/dsh-muse-code/releases/tag/v0.2.0
[0.4.3]: https://github.com/TheStreamCode/dsh-muse-code/releases/tag/v0.4.3
