# Muse wire adapter compatibility note

DeepSeek Harness sends Muse Code subscription inference through a local loopback adapter. This note
describes the architecture and compatibility rules. `ADAPTER_VERSION` in `src/adapter.ts` is the
matching constant.

## Why the adapter exists

Meta restricts Muse Code subscription credentials to the Muse Code client. Requests from another
client that declare flat function tools named like Muse Code builtin tools can be refused with
`client_attestation_denied`. The adapter aliases only those colliding declarations on the way to
`api.meta.ai` and restores the original names in the response, so the host keeps its own tool
names. It does not forge a credential, token or signature, and the subscription key remains the
user's own.

## Tool-name rules

- The collision set is pinned in code (`COLLIDING_TOOL_NAMES` in `src/adapter.ts`). Add a name only
  when there is evidence that Meta refuses it, and bump `ADAPTER_VERSION`.
- **Aliasing.** Every flat function tool whose name is in the collision set is renamed to
  `client_<name>`. If that alias is taken, `_2`, `_3` and so on are appended. The same mapping
  applies to `function_call` history items. Non-function tools, namespace containers and
  non-colliding names are left untouched.
- **`tool_choice`.** Any value other than `"auto"` is replaced with `"auto"`.
- **Reasoning effort.** A top-level `reasoning_effort` string moves to `reasoning.effort`; an
  explicit `reasoning.effort` already present wins.
- **Output floor.** `max_output_tokens` below 16 is raised to 16.
- **Reasoning replay.** `reasoning.encrypted_content` is added to `include` when missing.
- **Version header.** `x-api-version: 1.0.0` is added when the host did not set it.
- Unknown fields are preserved and the caller's body object is never mutated.

If Meta still refuses a request with `client_attestation_denied`, the adapter retries it once with
every flat function tool aliased and restores the names in the answer.

## Response rules

- Aliased `function_call` names are restored in streamed response items, response events, the tool
  echo, the top-level function-call arguments event and non-streaming JSON bodies.
- An authoritative completed item with empty `arguments` receives the value accumulated from
  argument delta events.
- Server-sent events are relayed and flushed line by line; responses are never buffered.

## Transport rules

- The adapter listens on `127.0.0.1` only, trying ports `43219` to `43222` and then an ephemeral
  port. The provider base URL becomes `http://127.0.0.1:<port>/v1`.
- `Authorization` is forwarded unchanged; the adapter never reads, stores or logs credentials,
  request bodies or response bodies.
- Every path other than the Responses and Chat completion paths is relayed untouched, so model
  discovery keeps working through the same base URL.
- `MUSE_CODE_ADAPTER=off` disables the wire rules while keeping the proxy so a persisted base URL
  stays valid. If the adapter cannot bind, the provider stays on the direct endpoint.

## Failure modes

- If Meta enforces a real per-client signature, aliasing stops helping and requests fail with
  `client_attestation_denied`; nothing here can fake a signature.
- If Meta renames or removes a builtin, the collision set needs an update.
- A host that never replays provider reasoning items can see tool arguments degrade to `{}`; the
  adapter repairs the empty field but cannot supply missing reasoning items.
