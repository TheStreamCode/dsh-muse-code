# Muse Code for DeepSeek Harness

Muse Code subscription integration for DeepSeek Harness.

[![CI](https://github.com/TheStreamCode/dsh-muse-code/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TheStreamCode/dsh-muse-code/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@thestreamcode/dsh-muse-code)](https://www.npmjs.com/package/@thestreamcode/dsh-muse-code)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

![Muse Code cover: the cream-colored Muse mascot riding a pixel-art whale under a violet aurora](assets/cover.webp)

**Muse Code for DeepSeek Harness connects the shipped Meta Muse Code subscription provider to the Settings page and the model picker.** DeepSeek Harness already ships Meta's `meta` provider and its device-code sign-in flow; this bundle declares the route, adds the **Muse Code OAuth** settings page and the `/muse-login` command, syncs the account model catalog and refreshes the short-lived key. Inference runs through a loopback adapter that keeps DSH tool declarations compatible with Meta's client rules.

> **Unofficial and experimental.** This plugin uses a Muse Code subscription credential from DeepSeek Harness. Meta's terms limit that credential to Muse Code, so this use may not be supported and Meta may suspend or revoke accounts or credentials. Use it at your own risk. Read [DISCLAIMER.md](DISCLAIMER.md) before installing. See [TRADEMARKS.md](TRADEMARKS.md) for trademark notices.

## Install

### From npm (recommended)

1. Open **Plugins** in the DSH sidebar.
2. Choose **Add plugin**.
3. Enter the package name and start the installation:

   ```text
   @thestreamcode/dsh-muse-code
   ```

4. Keep the installed bundle switched on and reload or restart DSH if it reports that a reload is needed.
5. Continue with the quick start below.

Opening **Plugins > Muse Code** asks DSH to check the registry for newer compatible versions; the bundle page has a **Versions** section with **Check again** and **Update**. Update replaces the installed version in place. This is an on-demand registry check, not a background auto-install. pnpm's configured release-age policy can delay a just-published version; it becomes available when that window passes.

### From GitHub source or a local checkout

Install `github:TheStreamCode/dsh-muse-code` with `dsh plugin --profile desktop add` for a source install, or `link:<path>` for a local checkout used in development. Neither is updated through the npm **Versions** section; rebuild and reload after source changes. For a `web` profile, install the npm package with `dsh plugin --profile web add @thestreamcode/dsh-muse-code`.

## Quick start

1. Install the bundle and reload or restart DSH when prompted.
2. Open **Settings → Muse Code OAuth** and press **Sign in with Meta**. The Host runs DSH's device-code flow, opens the verification page and shows the code.
3. Confirm the code on Meta's page; the page switches to **Signed in** and DSH stores the credential.
4. Pick a Muse model in the model picker, for example `muse-spark-1.3`.

If the Settings page cannot reach the Host, run `/muse-login` in a chat instead; it runs the same flow. Sign-in details are in [docs/sign-in.md](docs/sign-in.md) and [docs/settings-page.md](docs/settings-page.md).

## Features

- Declares the shipped `meta` provider route as `muse-code-oauth` for **Settings → Models** and the model picker.
- Syncs the account chat catalog into the route so new models appear without a DSH catalog update; an edited model list is never overwritten.
- Adds a **Muse Code OAuth** settings page with live status, device code and Meta page link, plus the `/muse-login` chat command.
- Paints the native credential dot on the provider row and re-mints the key before Meta's roughly 24-hour expiry.
- Routes inference through a loopback adapter that aliases colliding tool names and normalizes request parameters; `MUSE_CODE_ADAPTER=off` keeps the proxy and disables reshaping.
- Leaves credential handling to DSH: the shipped flow stores the sign-in and the plugin keeps the route's reference copy fresh.

## Requirements and compatibility

- DeepSeek Harness `0.3.0-rc.4` or a compatible 0.3.x release with the pi-ai `meta` provider; the package declares `engines.dsh: "^0.3.0-rc.4"`.
- Node.js 24 or newer on the DSH host, as declared by `engines.node`.
- A Meta account with an active Muse Code subscription.
- Runtime dependencies: none. TypeScript and `@types/node` are development-only.

## Configuration

| Setting | Purpose | Default |
| --- | --- | --- |
| `muse-code-oauth` route | The shipped `meta` route declared by the bundle. | declared on first boot |
| **Muse Code OAuth** page | Starts the device-code flow and follows status until **Signed in**. | available after install |
| `/muse-login` | The same sign-in from a chat or CLI surface. | available after install |
| Live model catalog | Account chat models written into the route when it has no list. | synced after sign-in |
| `META_API_KEY` | Not used by `muse-code-oauth`, which resolves `MUSE_CODE_SUB_TOKEN`; set it only on a separate pay-as-you-go route. | unset |
| `MUSE_CODE_ADAPTER` | `off` keeps the local proxy but disables the reshaping. | unset |
| Model | Any model the route serves. | `muse-spark-1.3` |

Installs upgraded from 0.3.x stored **Muse Code (Meta subscription)** as the route label. Version 0.4.0 renames that legacy label to `muse-code-oauth` on the next boot and keeps a display name edited by hand. Prompt caching behaves like any other pi-ai route; see [docs/prompt-caching.md](docs/prompt-caching.md).

## Privacy and security

The bundle calls `GET /v1/models` on `api.meta.ai` to sync the catalog and `/muse-code/key` to refresh the key. DSH owns the sign-in and credential store; verification happens on `https://auth.meta.com`. Sign-in routes are served by the Host's authenticated Web server, accept only the owner principal and send no cross-origin allow headers. The wire adapter listens on loopback only, forwards `Authorization` unchanged and never reads, stores or logs credentials or bodies. To remove access, remove the bundle and declared provider, and delete the `llm-pi-ai/meta` record while DSH is stopped. See [SECURITY.md](SECURITY.md), the [auth compatibility note](docs/AUTH_CONTRACT.md) and the [adapter compatibility note](docs/ADAPTER_CONTRACT.md).

## Troubleshooting

- **The `muse-code-oauth` row is missing.** The bundle was not loaded by the active profile or the profile lacks the `llm-pi-ai` adapter; reinstall for that profile, restart DSH and check for `did not activate` warnings.
- **The sign-in page cannot reach the Host.** Open the Meta page from the shown link, enter the code, and if the page never flips to **Signed in**, run `/muse-login` in a chat.
- **Meta rejects subscription requests with 403.** Confirm the adapter is running, `MUSE_CODE_ADAPTER` is not `off` and a loopback port can bind; signing in again does not change the gate.
- **Requests fail with 401.** Meta ended the stored session or the mirrored key lapsed while the plugin was disabled; sign in again.
- **A catalog model is missing.** Live sync only fills a route with no model list of its own; remove an edited list and restart DSH so sync can refill it.

More failures and diagnostics are in [docs/troubleshooting.md](docs/troubleshooting.md).

## Development

Requirements: Node.js 24 or newer and npm.

```sh
npm ci
npm run typecheck
npm test
```

`npm test` builds `lib/` and runs the `node:test` suite; no Meta account is needed. `lib/` is committed because DSH bundle installs from Git may not run a build; regenerate it with `npm run build` after any source change. The Client half is `client/client.js`, a hand-written classic script kept outside the TypeScript output.

## Support

Usage questions belong in GitHub Discussions; reproducible defects belong in GitHub Issues using the bug report form. See [SUPPORT.md](SUPPORT.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md); release history is in [CHANGELOG.md](CHANGELOG.md). Pull requests must pass the required CI checks.

## License

[MIT](LICENSE). The software is provided "as is"; see [DISCLAIMER.md](DISCLAIMER.md) for the risk notice and liability terms.

Maintained by Michael Gasperini (Mikesoft).
