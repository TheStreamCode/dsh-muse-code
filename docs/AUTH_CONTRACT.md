# Muse auth compatibility note

DeepSeek Harness implements this Meta device-code contract in its shipped pi-ai Meta provider
(`llm-pi-ai/meta`); this bundle relies on that implementation. The pinned values below describe
the compatible provider flow.

## Wire contract

| Item | Value |
| --- | --- |
| `CLIENT_ID` | `1031625952748946` |
| Device authorization | `https://auth.meta.com/oidc/device/authorization/` |
| Device token | `https://auth.meta.com/oidc/device/token/` |
| Key mint | `https://api.meta.ai/muse-code/key` |
| API version header | `x-api-version: 1.0.0` |
| Credential reference | `MUSE_CODE_SUB_TOKEN` |
| Inference base URL | `https://api.meta.ai/v1` |
| Inference wire adapter | see [`ADAPTER_CONTRACT.md`](ADAPTER_CONTRACT.md) (v3) |

DeepSeek Harness stores the sign-in as the OAuth credential record `llm-pi-ai/meta` and re-mints
its short-lived key, because the pi-ai adapter owns that flow. The pinned `MUSE_CODE_SUB_TOKEN`
reference describes the sibling plugins' credential, not DSH's.

## Behaviour

- Device flow: request a device code, poll the token endpoint, accept `authorization_pending`,
  increase the interval on `slow_down`, stop on a terminal error or at `expires_in`.
- Key mint: exchange the OAuth access token for the account-bound inference key; reject an
  inactive subscription or a pending payment.
- Persistence: DeepSeek Harness stores the sign-in as the `llm-pi-ai/meta` credential record and
  renews the key from it.
- Inference traffic goes through the loopback adapter described in
  [`ADAPTER_CONTRACT.md`](ADAPTER_CONTRACT.md). The adapter is part of the wire contract.
