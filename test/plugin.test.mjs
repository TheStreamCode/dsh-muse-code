import { test } from "node:test"
import assert from "node:assert/strict"
import { access, readFile } from "node:fs/promises"
import {
  apply,
  CREDENTIAL_REFERENCE,
  createLoginRouteHandler,
  createSignInState,
  createStatusRouteHandler,
  ensureMuseRoute,
  fetchLiveModelIds,
  formatSignInText,
  isChatModelId,
  inject,
  LOGIN_ROUTE,
  logoutMuseCode,
  mintInferenceKey,
  mirrorCredentialReference,
  museLoginCommand,
  museModelEntry,
  name,
  prettifyModelName,
  readSignInNotice,
  refreshCredentialRecord,
  signInPage,
  startSignIn,
  STATUS_ROUTE,
  syncCredentialState,
  syncMuseModels,
} from "../lib/index.js"

const PACKAGE = "@thestreamcode/dsh-muse-code"
const FLOW = {
  key: "llm-pi-ai/meta",
  label: "Meta",
  methods: [
    { id: "oauth", label: "Sign in with Meta" },
    { id: "api-key", label: "Meta Model API key" },
  ],
  inFlight: false,
}
const NEUTRAL_NOTICE = {
  message: "Enter this code on the verification page to finish signing in.",
  url: "https://auth.meta.com/oauth/device/",
  code: "ABCD-EFGH",
}
const STUB_ADAPTER = () =>
  Promise.resolve({ baseUrl: "http://127.0.0.1:43219/v1", close: async () => {} })
const OWNER_PEER = { principal: { kind: "owner" } }

function makeSettings(rows) {
  const updates = []
  const settings = {
    describe() {
      return rows.map((row) => ({ ...row }))
    },
    async update(ns, patch, revision) {
      updates.push({ ns, patch, revision })
    },
  }
  return { settings, updates }
}

function makeCredentials(configured = false, payload = undefined) {
  const calls = { deleted: [], unset: [], set: [] }
  return {
    calls,
    async describeRecord() {
      return { configured }
    },
    async readRecord() {
      return configured ? { kind: "grant", payload } : undefined
    },
    async deleteRecord(key) {
      calls.deleted.push(key)
    },
    async unset(reference) {
      calls.unset.push(reference)
    },
    async set(reference, value) {
      calls.set.push({ reference, value })
    },
  }
}

function makeContext(options = {}) {
  const flow = "flow" in options ? options.flow : FLOW
  const credentials = options.credentials ?? makeCredentials(false)
  const rows = options.settingsRows ?? [
    { ns: "llm-pi-ai", revision: 3, value: { providers: { meta: { displayName: "muse-code-oauth" } } } },
  ]
  const commands = []
  const children = []
  const routes = []
  const cancels = []
  const listeners = {}
  const listenerOptions = {}
  const { settings, updates } = makeSettings(rows)
  const ctx = {
    credentials,
    authorization: {
      describe(key) {
        assert.equal(key, "llm-pi-ai/meta")
        if (flow === undefined) return undefined
        return { ...flow, ...(options.inFlight === undefined ? {} : { inFlight: options.inFlight }) }
      },
      async begin() {
        throw new Error("unexpected begin")
      },
      cancel(key) {
        cancels.push(key)
      },
    },
    commands: {
      register(definition) {
        commands.push(definition)
        return () => {}
      },
    },
    logger: { info() {}, warn() {}, debug() {} },
    effect(callback) {
      return callback()
    },
    inject(dependencies, callback) {
      children.push({ dependencies })
      callback({ ...ctx, settings, credentials, webServer: { register(route) { routes.push(route); return () => {} } } })
      return () => {}
    },
    on(event, listener, options) {
      ;(listeners[event] ??= []).push(listener)
      ;(listenerOptions[event] ??= []).push(options)
      return () => {}
    },
  }
  return { ctx, commands, children, routes, cancels, updates, settings, credentials, rows, listeners, listenerOptions }
}

function makeResponse() {
  const state = { status: 0, headers: {}, body: "" }
  const response = {
    setHeader(name, value) {
      state.headers[name.toLowerCase()] = value
    },
    writeHead(status, headers) {
      state.status = status
      for (const [name, value] of Object.entries(headers ?? {})) state.headers[name.toLowerCase()] = value
    },
    end(text) {
      state.body = text === undefined ? "" : String(text)
    },
  }
  return { response, state }
}

test("manifest: bundle patch inserts one row and the client half is exported", async () => {
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"))
  assert.deepEqual(manifest.dsh.bundle, { patch: "./cordis.patch.yml" })
  assert.equal(manifest.dsh.client.platform, "web")
  assert.deepEqual(manifest.dsh.client.inject, ["@deepseek-ai/dsh-client-ui-settings"])
  assert.equal(
    manifest.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-settings-models"),
    false,
  )
  assert.equal(manifest.exports["./client"], "./client/client.js")
  assert.ok(manifest.files.includes("client/client.js"))
  assert.ok(manifest.files.includes("locale/*.json"))
  assert.equal(manifest.engines.dsh, "^0.4.0-rc.1")
  assert.match(manifest.engines.node, /^>=24/)
  assert.equal(manifest.main, "./lib/index.js")
  for (const target of ["./lib/index.js", "./client/client.js", "./assets/icon-180.png"]) {
    await access(new URL(`../${target.slice(2)}`, import.meta.url))
  }
  await access(new URL("../locale/en.json", import.meta.url))
  assert.equal(manifest.dependencies, undefined)

  const patch = await readFile(new URL("../cordis.patch.yml", import.meta.url), "utf8")
  assert.match(patch, new RegExp(`name: '${PACKAGE}'`))
  assert.equal(patch.match(/- id: muse-code/g)?.length, 1)
  assert.doesNotMatch(patch, /^\s*- id: muse-code-llm/m)
  assert.doesNotMatch(patch, /^\s*name: '@deepseek-ai\/dsh-llm-pi-ai'/m)
})

test("plugin registers the command, both routes, the settings write, and credentials", () => {
  const { ctx, commands, children, routes } = makeContext()
  apply(ctx, { adapter: STUB_ADAPTER })
  assert.equal(name, "dsh-muse-code")
  assert.deepEqual(inject, ["authorization", "commands"])
  assert.equal(commands.length, 1)
  assert.equal(commands[0].name, "muse-login")
  assert.deepEqual(children.map((child) => child.dependencies), [["credentials"], ["webServer"], ["settings"]])
  assert.deepEqual(
    routes.map((route) => [route.kind, route.path]),
    [
      ["exact", LOGIN_ROUTE],
      ["exact", STATUS_ROUTE],
    ],
  )
})

test("MUSE_CODE_ADAPTER=off reaches the adapter while the loopback route stays in place", () => {
  const disabled = []
  const { ctx } = makeContext()
  apply(ctx, {
    env: { MUSE_CODE_ADAPTER: "off" },
    adapter: async (options) => {
      disabled.push(options)
      return { baseUrl: "http://127.0.0.1:43219/v1", close: async () => {} }
    },
  })
  assert.equal(disabled.length, 1)
  assert.equal(disabled[0].passthrough, true)

  const enabled = []
  const normal = makeContext()
  apply(normal.ctx, {
    env: {},
    adapter: async (options) => {
      enabled.push(options)
      return { baseUrl: "http://127.0.0.1:43219/v1", close: async () => {} }
    },
  })
  assert.equal(enabled.length, 1)
  assert.equal(enabled[0].passthrough, false)
})

test("a Meta subscription client restriction is not reported as an invalid API key", async () => {
  const { ctx, listeners, listenerOptions } = makeContext()
  apply(ctx, { adapter: STUB_ADAPTER })
  const intercept = listeners["llm/stream"]?.[0]
  assert.equal(typeof intercept, "function")
  assert.equal(listenerOptions["llm/stream"]?.[0]?.global, true)

  const failure = {
    type: "finish",
    reason: {
      kind: "error",
      failure: {
        code: "AUTH",
        message: "HTTP 403: This API key is billed to a Muse Code subscription. Muse Code subscriptions cover requests from the Muse Code client only.",
      },
    },
  }
  async function* stream() { yield failure }
  const chunks = []
  for await (const chunk of intercept({ provider: "meta" }, stream)) chunks.push(chunk)
  assert.equal(chunks[0].reason.failure.code, "MUSE_CODE_CLIENT_RESTRICTED")
  assert.match(chunks[0].reason.failure.message, /Muse Code client/i)

  const untouched = []
  for await (const chunk of intercept({ provider: "another-provider" }, stream)) untouched.push(chunk)
  assert.deepEqual(untouched, [failure])

  const ordinaryAuthFailure = {
    type: "finish",
    reason: { kind: "error", failure: { code: "AUTH", message: "HTTP 401: invalid credential" } },
  }
  async function* ordinaryStream() { yield ordinaryAuthFailure }
  const ordinary = []
  for await (const chunk of intercept({ provider: "meta" }, ordinaryStream)) ordinary.push(chunk)
  assert.deepEqual(ordinary, [ordinaryAuthFailure])

  const attestation = {
    type: "finish",
    reason: { kind: "error", failure: { code: "AUTH", message: "403 client_attestation_denied", status: 403 } },
  }
  const delta = { type: "text-delta", index: 0, text: "partial" }
  async function* attestationStream() { yield delta; yield attestation }
  const transformed = []
  for await (const chunk of intercept({ provider: "meta" }, attestationStream)) transformed.push(chunk)
  assert.deepEqual(transformed[0], delta)
  assert.equal(transformed[1].reason.failure.status, 403)
  assert.equal(transformed[1].reason.failure.code, "MUSE_CODE_CLIENT_RESTRICTED")
  assert.equal(attestation.reason.failure.code, "AUTH")
})

test("the Muse login never falls back to an API-key prompt", async () => {
  const { ctx } = makeContext({ flow: { ...FLOW, methods: [{ id: "api-key", label: "API key" }] } })
  let started = false
  ctx.authorization.begin = async () => { started = true; return { status: "authorized" } }
  const result = await museLoginCommand(ctx).handler({})
  assert.equal(started, false)
  assert.equal(result.kind, "error")
  assert.match(result.text, /browser|oauth/i)
})

test("route declaration wires the credential-dot reference", async () => {
  const absent = makeSettings([{ ns: "llm-pi-ai", revision: 7, value: { providers: { "opencode-go": { apiKeyEnv: "X" } } } }])
  assert.equal(await ensureMuseRoute(absent.settings, undefined, { attempts: 1 }), true)
  assert.equal(absent.updates.length, 1)
  assert.deepEqual(absent.updates[0].patch, {
    providers: {
      meta: { displayName: "muse-code-oauth", apiKeyEnv: CREDENTIAL_REFERENCE },
    },
  })

  const declared = makeSettings([
    { ns: "llm-pi-ai", revision: 1, value: { providers: { meta: { displayName: "kept" } } } },
  ])
  assert.equal(await ensureMuseRoute(declared.settings, undefined, { attempts: 1 }), true)
  assert.deepEqual(declared.updates[0].patch, { providers: { meta: { apiKeyEnv: CREDENTIAL_REFERENCE } } })

  // Routes declared by an older build carry the legacy label; the next refresh
  // migrates it to the current name.
  const legacy = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 4,
      value: {
        providers: {
          meta: { displayName: "Muse Code (Meta subscription)", apiKeyEnv: CREDENTIAL_REFERENCE },
        },
      },
    },
  ])
  assert.equal(await ensureMuseRoute(legacy.settings, undefined, { attempts: 1 }), true)
  assert.deepEqual(legacy.updates[0].patch, {
    providers: { meta: { displayName: "muse-code-oauth" } },
  })

  // A display name the user chose is never rewritten.
  const customName = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 4,
      value: { providers: { meta: { displayName: "My Muse", apiKeyEnv: CREDENTIAL_REFERENCE } } },
    },
  ])
  assert.equal(await ensureMuseRoute(customName.settings, undefined, { attempts: 1 }), false)
  assert.equal(customName.updates.length, 0)

  const complete = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 2,
      value: { providers: { meta: { displayName: "kept", apiKeyEnv: CREDENTIAL_REFERENCE } } },
    },
  ])
  assert.equal(await ensureMuseRoute(complete.settings, undefined, { attempts: 1 }), false)
  assert.equal(complete.updates.length, 0)

  // A declared route is pointed at the local adapter; only baseURL changes.
  const adapterBacked = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 5,
      value: { providers: { meta: { displayName: "kept", apiKeyEnv: CREDENTIAL_REFERENCE } } },
    },
  ])
  assert.equal(
    await ensureMuseRoute(adapterBacked.settings, undefined, {
      attempts: 1,
      baseUrl: "http://127.0.0.1:43219/v1",
    }),
    true,
  )
  assert.deepEqual(adapterBacked.updates[0].patch, {
    providers: { meta: { baseURL: "http://127.0.0.1:43219/v1" } },
  })

  // A restart on another port moves the route without touching anything else.
  const moved = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 6,
      value: {
        providers: {
          meta: {
            displayName: "kept",
            apiKeyEnv: CREDENTIAL_REFERENCE,
            baseURL: "http://127.0.0.1:43219/v1",
          },
        },
      },
    },
  ])
  assert.equal(
    await ensureMuseRoute(moved.settings, undefined, {
      attempts: 1,
      baseUrl: "http://127.0.0.1:43220/v1",
    }),
    true,
  )
  assert.deepEqual(moved.updates[0].patch, {
    providers: { meta: { baseURL: "http://127.0.0.1:43220/v1" } },
  })

  const alreadyRouted = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 7,
      value: {
        providers: {
          meta: {
            displayName: "kept",
            apiKeyEnv: CREDENTIAL_REFERENCE,
            baseURL: "http://127.0.0.1:43219/v1",
          },
        },
      },
    },
  ])
  assert.equal(
    await ensureMuseRoute(alreadyRouted.settings, undefined, {
      attempts: 1,
      baseUrl: "http://127.0.0.1:43219/v1",
    }),
    false,
  )
  assert.equal(alreadyRouted.updates.length, 0)
})

test("a stored loopback baseURL falls back to the direct endpoint when the adapter cannot bind", async () => {
  const stale = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 8,
      value: {
        providers: {
          meta: {
            displayName: "muse-code-oauth",
            apiKeyEnv: CREDENTIAL_REFERENCE,
            baseURL: "http://127.0.0.1:43219/v1",
          },
        },
      },
    },
  ])
  assert.equal(await ensureMuseRoute(stale.settings, undefined, { attempts: 1 }), true)
  assert.deepEqual(stale.updates[0].patch, {
    providers: { meta: { baseURL: "https://api.meta.ai/v1" } },
  })

  const custom = makeSettings([
    {
      ns: "llm-pi-ai",
      revision: 8,
      value: {
        providers: {
          meta: {
            displayName: "muse-code-oauth",
            apiKeyEnv: CREDENTIAL_REFERENCE,
            baseURL: "https://gateway.example/v1",
          },
        },
      },
    },
  ])
  assert.equal(await ensureMuseRoute(custom.settings, undefined, { attempts: 1 }), false)
  assert.equal(custom.updates.length, 0)
})

test("seam notices and raw adapter notices both become instructions", () => {
  const neutral = readSignInNotice(NEUTRAL_NOTICE)
  assert.deepEqual(neutral, {
    url: NEUTRAL_NOTICE.url,
    completeUrl: `${NEUTRAL_NOTICE.url}?code=ABCD-EFGH`,
    code: "ABCD-EFGH",
    message: NEUTRAL_NOTICE.message,
  })
  const raw = readSignInNotice({
    type: "device_code",
    userCode: "WXYZ",
    verificationUri: "https://auth.meta.com/oauth/device/?theme=dark",
  })
  assert.equal(raw.completeUrl, "https://auth.meta.com/oauth/device/?theme=dark&code=WXYZ")
  assert.equal(readSignInNotice({ message: "Signing in…" }), undefined)
  assert.equal(readSignInNotice({ url: "not a url" }), undefined)
  assert.equal(readSignInNotice({ url: "file:///etc/passwd" }), undefined)
})

test("instruction text carries the code and the browser hint", () => {
  const instruction = readSignInNotice(NEUTRAL_NOTICE)
  const opened = formatSignInText(instruction, true)
  assert.match(opened, /ABCD-EFGH/)
  assert.match(opened, /browser tab should have opened/)
  assert.doesNotMatch(opened, /https:\/\/auth\.meta\.com/)
  const manual = formatSignInText(instruction, false)
  assert.match(manual, /Open the sign-in page/)
  assert.match(manual, /https:\/\/auth\.meta\.com\/oauth\/device\/\?code=ABCD-EFGH/)
})

test("the command waits for Meta and reports the final state", async () => {
  const { ctx } = makeContext()
  const opened = []
  ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { status: "authorized" }
  }
  const result = await museLoginCommand(ctx, {
    openBrowser(url) {
      opened.push(url)
      return true
    },
  }).handler({})
  assert.equal(result.kind, "success")
  assert.match(result.text, /signed in/i)
  assert.deepEqual(opened, [NEUTRAL_NOTICE.url + "?code=ABCD-EFGH"])
})

test("the command returns the instructions when no browser opened", async () => {
  const { ctx } = makeContext()
  ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    return new Promise((resolve) => setTimeout(() => resolve({ status: "cancelled" }), 60))
  }
  const result = await museLoginCommand(ctx, { openBrowser: () => false, waitForResultMs: 0 }).handler({})
  assert.equal(result.kind, "success")
  assert.match(result.text, /ABCD-EFGH/)
  assert.match(result.text, /https:\/\/auth\.meta\.com\/oauth\/device\/\?code=ABCD-EFGH/)
})

test("the command reports a missing flow, a busy flow, and a failed attempt", async () => {
  const missing = makeContext({ flow: undefined })
  const missingResult = await museLoginCommand(missing.ctx).handler({})
  assert.equal(missingResult.kind, "error")
  assert.match(missingResult.text, /Muse Code is unavailable/)

  const busy = makeContext({ inFlight: true })
  const busyResult = await museLoginCommand(busy.ctx).handler({})
  assert.equal(busyResult.kind, "error")
  assert.match(busyResult.text, /already running/)

  const failing = makeContext()
  failing.ctx.authorization.begin = async () => {
    throw new Error("Meta login was denied.")
  }
  const failedResult = await museLoginCommand(failing.ctx).handler({})
  assert.equal(failedResult.kind, "error")
  assert.match(failedResult.text, /Meta login was denied\./)
})

test("the login route starts the sign-in and answers JSON for the owner without wildcard CORS", async () => {
  const { ctx } = makeContext()
  ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    return { status: "authorized" }
  }
  const handler = createLoginRouteHandler(ctx, { openBrowser: () => true })
  const { response, state } = makeResponse()
  await handler({ method: "POST" }, response, OWNER_PEER)
  assert.equal(state.status, 200)
  assert.equal(state.headers["access-control-allow-origin"], undefined)
  const payload = JSON.parse(state.body)
  assert.equal(payload.ok, true)
  assert.equal(payload.code, "ABCD-EFGH")
  assert.equal(payload.opened, false, "an already authorized flow opens no browser")
  assert.match(payload.text, /signed in/i)
})

test("the login route answers a plain navigation with a start page and no device flow", async () => {
  const { ctx } = makeContext()
  let started = 0
  ctx.authorization.begin = async (request) => {
    started += 1
    request.interaction.notify(NEUTRAL_NOTICE)
    return { status: "authorized" }
  }
  const handler = createLoginRouteHandler(ctx, { openBrowser: () => true })
  const { response, state } = makeResponse()
  await handler({ method: "GET" }, response, OWNER_PEER)
  assert.equal(state.status, 200)
  assert.match(state.headers["content-type"] ?? "", /text\/html/)
  assert.equal(started, 0, "loading the page must not start a device flow")
  assert.match(state.body, /Start sign-in/)
  assert.match(state.body, new RegExp(LOGIN_ROUTE))
  assert.match(state.body, new RegExp(STATUS_ROUTE))
  assert.match(state.body, /pagehide/, "the page clears its poll timer on unload")
  assert.match(state.body, /clearTimeout/)
  const script = state.body.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  assert.doesNotThrow(() => new Function(script))
})

test("a navigation while a flow runs adopts it without starting or cancelling another", async () => {
  const running = makeContext({ inFlight: true })
  let started = 0
  running.ctx.authorization.begin = async () => {
    started += 1
    return { status: "cancelled" }
  }
  const { response, state } = makeResponse()
  await createLoginRouteHandler(running.ctx)({ method: "GET" }, response, OWNER_PEER)
  assert.equal(state.status, 200)
  assert.equal(started, 0)
  assert.deepEqual(running.cancels, [], "opening the page leaves the running flow alone")
})

/** Minimal document, window and timer stubs for the served sign-in page. */
function createPageHarness() {
  const elements = new Map()
  const elementListeners = new Map()
  const windowListeners = new Map()
  for (const id of ["text", "code-row", "code", "link-row", "link", "error", "start"]) {
    const node = {
      id,
      hidden: false,
      textContent: "",
      href: "",
      disabled: false,
      addEventListener(type, listener) {
        elementListeners.set(`${id}:${type}`, listener)
      },
      removeAttribute(name) {
        if (name === "href") node.href = ""
      },
    }
    elements.set(id, node)
  }
  const timers = new Map()
  const cleared = []
  let nextTimer = 1
  return {
    document: { getElementById: (id) => elements.get(id) ?? null },
    window: {
      addEventListener(type, listener) {
        windowListeners.set(type, listener)
      },
    },
    elements,
    elementListeners,
    windowListeners,
    timers,
    cleared,
    setTimeout(callback) {
      const id = nextTimer
      nextTimer += 1
      timers.set(id, callback)
      return id
    },
    clearTimeout(id) {
      cleared.push(id)
      timers.delete(id)
    },
    fireTimer(id) {
      const callback = timers.get(id)
      timers.delete(id)
      callback()
    },
  }
}

async function settle() {
  await new Promise((resolve) => setImmediate(resolve))
}

test("the served page starts only on request, adopts the flow, and clears its timer", async () => {
  const html = signInPage()
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
  assert.ok(script)
  const page = createPageHarness()
  const calls = []
  const queue = [{ ok: true, body: { state: "idle" } }]
  const fetchStub = (url, init) => {
    calls.push({ url, method: init?.method ?? "GET" })
    const next = queue.shift()
    return Promise.resolve({
      ok: next.ok !== false,
      status: next.status ?? 200,
      json: () => Promise.resolve(next.body),
    })
  }
  const boot = new Function("document", "window", "fetch", "setTimeout", "clearTimeout", script)
  boot(page.document, page.window, fetchStub, (fn) => page.setTimeout(fn), (id) => page.clearTimeout(id))
  await settle()

  assert.deepEqual(calls, [{ url: STATUS_ROUTE, method: "GET" }])
  assert.equal(page.elements.get("start").hidden, false)
  assert.match(page.elements.get("text").textContent, /Not signed in/)
  assert.equal(page.timers.size, 0)

  queue.push({
    ok: true,
    body: {
      ok: true,
      text: "Muse Code sign-in started. Confirm the code ABCD-EFGH there.",
      code: "ABCD-EFGH",
      url: "https://auth.meta.com/oidc/device/?code=ABCD-EFGH",
    },
  })
  await page.elementListeners.get("start:click")()
  await settle()
  assert.deepEqual(calls[1], { url: LOGIN_ROUTE, method: "POST" })
  assert.equal(page.elements.get("code").textContent, "ABCD-EFGH")
  assert.equal(page.elements.get("code-row").hidden, false)
  assert.equal(page.elements.get("link").href, "https://auth.meta.com/oidc/device/?code=ABCD-EFGH")
  assert.equal(page.elements.get("link-row").hidden, false)
  assert.equal(page.elements.get("start").hidden, true)
  assert.equal(page.timers.size, 1, "a pending flow polls the status route")

  const firstTimer = [...page.timers.keys()][0]
  queue.push({ ok: true, body: { state: "authorized", text: "Muse Code is signed in." } })
  page.fireTimer(firstTimer)
  await settle()
  assert.match(page.elements.get("text").textContent, /signed in/i)
  assert.equal(page.elements.get("start").textContent, "Sign in again")
  assert.equal(page.elements.get("start").hidden, false)
  assert.equal(page.timers.size, 0)

  queue.push(
    {
      ok: false,
      status: 409,
      body: { ok: false, reason: "busy", text: "A Muse Code sign-in is already running." },
    },
    {
      ok: true,
      body: { state: "pending", text: "Confirm the code BUSY-CODE there.", code: "BUSY-CODE" },
    },
  )
  await page.elementListeners.get("start:click")()
  await settle()
  assert.equal(page.elements.get("code").textContent, "BUSY-CODE")
  assert.match(page.elements.get("text").textContent, /BUSY-CODE|already running/)
  assert.equal(page.timers.size, 1, "a refused start follows the running flow")

  queue.push({
    ok: true,
    body: {
      ok: true,
      text: "Muse Code sign-in started.",
      code: "ZZZZ-ZZZZ",
      url: "javascript:alert(1)",
    },
  })
  await page.elementListeners.get("start:click")()
  await settle()
  assert.equal(page.elements.get("code").textContent, "ZZZZ-ZZZZ")
  assert.equal(page.elements.get("link-row").hidden, true, "a non-http(s) link is never rendered")
  assert.equal(page.elements.get("link").href, "")
  assert.equal(page.timers.size, 1)

  const pendingTimer = [...page.timers.keys()][0]
  page.windowListeners.get("pagehide")()
  assert.equal(page.timers.size, 0, "closing the page clears its poll timer")
  assert.ok(page.cleared.includes(pendingTimer))
  assert.equal(page.windowListeners.has("beforeunload"), true)
})

test("the login route reports a busy flow and times out with a cancel", async () => {
  const busy = makeContext({ inFlight: true })
  const busyResponse = makeResponse()
  await createLoginRouteHandler(busy.ctx)({ method: "POST" }, busyResponse.response, OWNER_PEER)
  assert.equal(busyResponse.state.status, 409)
  assert.equal(JSON.parse(busyResponse.state.body).reason, "busy")
  assert.deepEqual(busy.cancels, [], "a refused second start does not cancel the running flow")

  const slow = makeContext()
  slow.ctx.authorization.begin = () => new Promise((resolve) => setTimeout(() => resolve({ status: "cancelled" }), 50))
  const slowResponse = makeResponse()
  await createLoginRouteHandler(slow.ctx, { timeoutMs: 5 })({ method: "POST" }, slowResponse.response, OWNER_PEER)
  assert.equal(slowResponse.state.status, 504)
  assert.deepEqual(slow.cancels, ["llm-pi-ai/meta"])
})

test("a seam-level concurrent refusal is reported as busy instead of a failure", async () => {
  const context = makeContext()
  context.ctx.authorization.begin = async () => {
    throw new Error('an authorization attempt for "llm-pi-ai/meta" is already running')
  }
  const { response, state } = makeResponse()
  await createLoginRouteHandler(context.ctx)({ method: "POST" }, response, OWNER_PEER)
  assert.equal(state.status, 409)
  assert.equal(JSON.parse(state.body).reason, "busy")
  assert.deepEqual(context.cancels, [])
})

test("a notice timeout keeps its failure message after the cancelled attempt settles", async () => {
  const state = createSignInState()
  const context = makeContext()
  context.ctx.authorization.begin = () =>
    new Promise((resolve) => setTimeout(() => resolve({ status: "cancelled" }), 40))
  const outcome = await startSignIn(context.ctx, { state, timeoutMs: 2, openBrowser: () => false })
  assert.equal(outcome.ok, false)
  assert.equal(outcome.reason, "timeout")
  assert.equal(state.get().state, "failed")
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(state.get().state, "failed")
  assert.match(state.get().text ?? "", /did not answer in time/)
})

test("a sign-in that settles while its notice is handled does not stay pending", async () => {
  const cancelledState = createSignInState()
  const cancelled = makeContext()
  cancelled.ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    return { status: "cancelled" }
  }
  const cancelledOutcome = await startSignIn(cancelled.ctx, {
    state: cancelledState,
    openBrowser: () => false,
  })
  assert.equal(cancelledOutcome.ok, false)
  assert.equal(cancelledState.get().state, "cancelled")

  const authorizedState = createSignInState()
  const authorized = makeContext()
  const opened = []
  authorized.ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    return { status: "authorized" }
  }
  const authorizedOutcome = await startSignIn(authorized.ctx, {
    state: authorizedState,
    openBrowser: (url) => {
      opened.push(url)
      return true
    },
  })
  assert.equal(authorizedOutcome.ok, true)
  assert.match(authorizedOutcome.text, /signed in/i)
  assert.equal(authorizedState.get().state, "authorized")
  assert.deepEqual(opened, [], "an already authorized sign-in needs no browser hand-off")
})

test("a reloaded pending status keeps the device code and its Meta URL", async () => {
  let release
  const hold = new Promise((resolve) => { release = resolve })
  const started = makeContext()
  started.ctx.authorization.begin = async (request) => {
    request.interaction.notify(NEUTRAL_NOTICE)
    await hold
    return { status: "cancelled" }
  }
  const state = createSignInState()
  const outcome = await startSignIn(started.ctx, { state, openBrowser: () => false })
  assert.equal(outcome.ok, true)
  assert.equal(state.get().url, NEUTRAL_NOTICE.url + "?code=ABCD-EFGH")

  const pending = makeContext({ inFlight: true })
  const response = makeResponse()
  await createStatusRouteHandler(pending.ctx, { state, credentials: () => pending.credentials })(
    { method: "GET" },
    response.response,
    OWNER_PEER,
  )
  const body = JSON.parse(response.state.body)
  assert.equal(body.state, "pending")
  assert.equal(body.code, "ABCD-EFGH")
  assert.equal(body.url, NEUTRAL_NOTICE.url + "?code=ABCD-EFGH")
  release()
  await new Promise((resolve) => setTimeout(resolve, 0))
})

test("the status route reports authorized, pending, failed, and idle", async () => {
  const authorized = makeContext({ credentials: makeCredentials(true) })
  const authorizedResponse = makeResponse()
  await createStatusRouteHandler(authorized.ctx, { credentials: () => authorized.credentials })(
    { method: "GET" },
    authorizedResponse.response,
    OWNER_PEER,
  )
  assert.equal(JSON.parse(authorizedResponse.state.body).state, "authorized")

  const state = createSignInState()
  state.set({ state: "pending", text: "Confirm", code: "ABCD", at: Date.now() })
  const pending = makeContext({ inFlight: true })
  const pendingResponse = makeResponse()
  await createStatusRouteHandler(pending.ctx, { state, credentials: () => pending.credentials })(
    { method: "GET" },
    pendingResponse.response,
    OWNER_PEER,
  )
  const pendingBody = JSON.parse(pendingResponse.state.body)
  assert.equal(pendingBody.state, "pending")
  assert.equal(pendingBody.code, "ABCD")

  const failedState = createSignInState()
  failedState.set({ state: "failed", text: "Denied", at: Date.now() })
  const failed = makeContext()
  const failedResponse = makeResponse()
  await createStatusRouteHandler(failed.ctx, { state: failedState, credentials: () => failed.credentials })(
    { method: "GET" },
    failedResponse.response,
    OWNER_PEER,
  )
  assert.equal(JSON.parse(failedResponse.state.body).state, "failed")

  const idle = makeContext()
  const idleResponse = makeResponse()
  await createStatusRouteHandler(idle.ctx, { credentials: () => idle.credentials })(
    { method: "GET" },
    idleResponse.response,
    OWNER_PEER,
  )
  assert.equal(JSON.parse(idleResponse.state.body).state, "idle")
})

test("the sign-in and status routes reject non-owner and anonymous peers", async () => {
  const { ctx } = makeContext()
  let started = false
  ctx.authorization.begin = async () => {
    started = true
    return { status: "authorized" }
  }
  const guest = { principal: { kind: "guest" } }

  const deniedLogin = makeResponse()
  await createLoginRouteHandler(ctx, { openBrowser: () => true })(
    { method: "POST" }, deniedLogin.response, guest,
  )
  assert.equal(deniedLogin.state.status, 403)
  assert.equal(JSON.parse(deniedLogin.state.body).reason, "owner-only")
  assert.equal(started, false, "a non-owner never starts the device-code flow")

  const deniedPage = makeResponse()
  await createLoginRouteHandler(ctx)({ method: "GET" }, deniedPage.response, guest)
  assert.equal(deniedPage.state.status, 403, "the sign-in page is owner-only too")
  assert.equal(started, false)

  const deniedStatus = makeResponse()
  await createStatusRouteHandler(ctx, { credentials: () => ctx.credentials })(
    { method: "GET" }, deniedStatus.response, guest,
  )
  assert.equal(deniedStatus.state.status, 403)
  assert.equal(JSON.parse(deniedStatus.state.body).reason, "owner-only")

  const anonymous = makeResponse()
  await createStatusRouteHandler(ctx, { credentials: () => ctx.credentials })(
    { method: "GET" }, anonymous.response,
  )
  assert.equal(anonymous.state.status, 403)
})

test("model entries mirror the catalog for Spark and use family defaults otherwise", () => {
  assert.equal(prettifyModelName("muse-wonder-full-1.0-contributor"), "Muse Wonder Full 1.0 Contributor")
  const spark13 = museModelEntry("muse-spark-1.3")
  assert.equal(spark13.name, "Muse Spark 1.3")
  assert.equal(spark13.contextWindow, 1_048_576)
  assert.equal(spark13.maxTokens, 131_072)
  assert.equal(spark13.reasoningEfforts.max, "max")
  assert.equal(museModelEntry("muse-spark-1.2").reasoningEfforts.max, undefined)
  const wonder = museModelEntry("muse-wonder-1.0")
  assert.equal(wonder.name, "Muse Wonder")
  assert.equal(wonder.reasoningEfforts.max, "max")
  const ember = museModelEntry("muse-ember-1.0")
  assert.equal(ember.name, "Muse Ember")
  assert.equal(ember.maxTokens, 524_288)
  assert.equal(ember.reasoningEfforts.max, "max")
  assert.equal(museModelEntry("muse-ember-1.1").maxTokens, 524_288)
  assert.equal(museModelEntry("muse-ember-1.1").reasoningEfforts.max, "max")
  assert.equal(museModelEntry("muse-spark-1.3-contributor").reasoningEfforts.max, undefined)
  const contributor12 = museModelEntry("muse-spark-1.2-contributor")
  assert.equal(contributor12.id, "muse-spark-1.2-contributor")
  assert.equal(contributor12.name, "Muse Spark 1.2 Contributor")
  assert.deepEqual(contributor12.input, ["text", "image"])
  assert.equal(contributor12.reasoningEfforts.high, "high")
  assert.equal(contributor12.reasoningEfforts.max, undefined)
  assert.equal(museModelEntry("muse-future-2.0").contextWindow, 1_048_576)
  assert.equal(museModelEntry("muse-future-2.0").maxTokens, 131_072)

  assert.equal(isChatModelId("muse-wonder-1.0"), true)
  assert.equal(isChatModelId("muse-image-1.0"), false)
  assert.equal(isChatModelId("muse-voice-transcribe-1.0"), false)
  assert.equal(isChatModelId("sam-segmentation"), false)
})

test("the model sync writes the live chat catalog into the declared route", async () => {
  const { settings, updates } = makeContext()
  const wrote = await syncMuseModels(settings, undefined, {
    credentials: () => makeCredentials(true, { access: "secret-key" }),
    fetchModelIds: async (access) => {
      assert.equal(access, "secret-key")
      return ["muse-spark-1.3", "muse-wonder-1.0", "muse-image-1.0", "muse-spark-1.3"]
    },
  })
  assert.equal(wrote, true)
  assert.equal(updates.length, 1)
  const profile = updates[0].patch.providers.meta
  assert.deepEqual(
    profile.models.map((model) => model.id),
    ["muse-spark-1.3", "muse-wonder-1.0"],
  )
  assert.equal(Object.hasOwn(profile, "displayName"), false)
})

test("the model sync keeps a display name the user edited", async () => {
  const { settings, updates } = makeContext({
    settingsRows: [
      {
        ns: "llm-pi-ai",
        revision: 2,
        value: {
          providers: {
            meta: { displayName: "My Muse", apiKeyEnv: CREDENTIAL_REFERENCE },
          },
        },
      },
    ],
  })
  const wrote = await syncMuseModels(settings, undefined, {
    credentials: () => makeCredentials(true, { access: "secret-key" }),
    fetchModelIds: async () => ["muse-spark-1.3"],
  })
  assert.equal(wrote, true)
  assert.equal(Object.hasOwn(updates[0].patch.providers.meta, "displayName"), false)
  assert.deepEqual(updates[0].patch.providers.meta.models.map((model) => model.id), ["muse-spark-1.3"])
})

test("the model sync leaves an existing models list alone and skips without a key", async () => {
  const withModels = makeContext({
    settingsRows: [
      { ns: "llm-pi-ai", revision: 1, value: { providers: { meta: { models: [{ id: "muse-spark-1.3" }] } } } },
    ],
  })
  assert.equal(
    await syncMuseModels(withModels.settings, undefined, {
      credentials: () => makeCredentials(true, { access: "key" }),
      fetchModelIds: async () => ["muse-wonder-1.0"],
    }),
    false,
  )
  assert.equal(withModels.updates.length, 0)

  // The Settings form projects an absent array as []; that must not look like a
  // user-owned catalog.
  const projectedEmpty = makeContext({
    settingsRows: [{ ns: "llm-pi-ai", revision: 1, value: { providers: { meta: { models: [] } } } }],
  })
  assert.equal(
    await syncMuseModels(projectedEmpty.settings, undefined, {
      credentials: () => makeCredentials(true, { access: "key" }),
      fetchModelIds: async () => ["muse-wonder-1.0"],
    }),
    true,
  )
  assert.equal(projectedEmpty.updates.length, 1)

  const unsigned = makeContext()
  assert.equal(
    await syncMuseModels(unsigned.settings, undefined, {
      credentials: () => makeCredentials(false),
      fetchModelIds: async () => ["muse-wonder-1.0"],
    }),
    false,
  )
  assert.equal(unsigned.updates.length, 0)
})

test("fetchLiveModelIds parses the account catalog", async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: [{ id: "muse-spark-1.3" }, { id: "muse-wonder-1.0" }, { nope: 1 }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  try {
    assert.deepEqual(await fetchLiveModelIds("key"), ["muse-spark-1.3", "muse-wonder-1.0"])
  } finally {
    globalThis.fetch = original
  }
})

function makeCredentialStore({ record, probe } = {}) {
  const calls = { set: [], unset: [], modify: [] }
  const store = {
    record,
    calls,
    async describeRecord() {
      return { configured: store.record !== undefined }
    },
    async readRecord() {
      return store.record
    },
    async resolve() {
      return probe
    },
    async set(ref, value) {
      calls.set.push({ ref, value })
    },
    async unset(ref) {
      calls.unset.push(ref)
    },
    async modifyRecord(key, update) {
      calls.modify.push(key)
      const next = await update(store.record)
      if (next !== undefined) store.record = next
      return next
    },
  }
  return store
}

const OAUTH_RECORD = {
  kind: "grant",
  payload: { type: "oauth", access: "minted-key", refresh: "identity-token", expires: 0 },
}

test("the credential reference mirrors the record and clears when signed out", async () => {
  const signedIn = makeCredentialStore({ record: { ...OAUTH_RECORD, payload: { ...OAUTH_RECORD.payload } } })
  assert.equal(await mirrorCredentialReference(signedIn), true)
  assert.deepEqual(signedIn.calls.set, [{ ref: CREDENTIAL_REFERENCE, value: "minted-key" }])

  const unchanged = makeCredentialStore({ record: OAUTH_RECORD, probe: { value: "minted-key", source: "store" } })
  assert.equal(await mirrorCredentialReference(unchanged), true)
  assert.equal(unchanged.calls.set.length, 0)

  const signedOut = makeCredentialStore({})
  assert.equal(await mirrorCredentialReference(signedOut), false)
  assert.deepEqual(signedOut.calls.unset, [CREDENTIAL_REFERENCE])
})

test("a near-expiry record is re-minted and stored back without touching the identity token", async () => {
  const now = 1_000_000
  const store = makeCredentialStore({
    record: { kind: "grant", payload: { type: "oauth", access: "old-key", refresh: "identity-token", expires: now + 60_000 } },
  })
  const requests = []
  const fetchImpl = async (url, init) => {
    requests.push({ url, authorization: init.headers.Authorization, version: init.headers["x-api-version"] })
    return new Response(JSON.stringify({ api_key: "fresh-key" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }
  assert.equal(await refreshCredentialRecord(store, { now: () => now, fetchImpl }), true)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, "https://api.meta.ai/muse-code/key")
  assert.equal(requests[0].authorization, "Bearer identity-token")
  assert.equal(requests[0].version, "1.0.0")
  assert.equal(store.record.payload.access, "fresh-key")
  assert.equal(store.record.payload.refresh, "identity-token")
  assert.equal(store.record.payload.expires, now + 24 * 60 * 60 * 1000)
})

test("a record far from expiry is left alone", async () => {
  const now = 1_000_000
  const store = makeCredentialStore({
    record: { kind: "grant", payload: { type: "oauth", access: "key", refresh: "identity", expires: now + 7 * 60 * 60 * 1000 } },
  })
  let fetched = 0
  const fetchImpl = async () => {
    fetched += 1
    return new Response("{}", { status: 200 })
  }
  assert.equal(await refreshCredentialRecord(store, { now: () => now, fetchImpl }), false)
  assert.equal(fetched, 0)
})

test("syncCredentialState refreshes and mirrors in one pass", async () => {
  const now = 1_000_000
  const store = makeCredentialStore({
    record: { kind: "grant", payload: { type: "oauth", access: "old", refresh: "identity", expires: now - 1 } },
  })
  const fetchImpl = async () =>
    new Response(JSON.stringify({ api_key: "fresh" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  const result = await syncCredentialState(store, { now: () => now, fetchImpl })
  assert.deepEqual(result, { refreshed: true, mirrored: true })
  assert.equal(store.calls.modify.length, 1)
  assert.deepEqual(store.calls.set, [{ ref: CREDENTIAL_REFERENCE, value: "fresh" }])
})

test("mintInferenceKey rejects a failed mint", async () => {
  const fetchImpl = async () => new Response("{}", { status: 401 })
  assert.equal(await mintInferenceKey("identity", fetchImpl), undefined)
})

test("logoutMuseCode drops the record and its mirrored reference", async () => {
  const credentials = makeCredentials(true, { access: "key", refresh: "identity", expires: Date.now() + 1e6 })
  await logoutMuseCode(credentials)
  assert.deepEqual(credentials.calls.deleted, ["llm-pi-ai/meta"])
  assert.deepEqual(credentials.calls.unset, [CREDENTIAL_REFERENCE])
})

test("deleting the route in Settings signs out the subscription", async () => {
  // No record: the boot refresh must not reach the network for this test.
  const credentials = makeCredentials(false)
  const context = makeContext({ credentials })
  apply(context.ctx, { adapter: STUB_ADAPTER })
  await new Promise((resolve) => setTimeout(resolve, 150))
  context.rows.splice(0, context.rows.length, { ns: "llm-pi-ai", revision: 9, value: { providers: {} } })
  for (const listener of context.listeners["settings/document-updated"] ?? []) listener("llm-pi-ai")
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual(credentials.calls.deleted, ["llm-pi-ai/meta"])
  assert.ok(credentials.calls.unset.includes(CREDENTIAL_REFERENCE))
})

test("a settings update without a previously declared route does not sign out", async () => {
  const credentials = makeCredentials(false)
  const context = makeContext({
    credentials,
    settingsRows: [{ ns: "llm-pi-ai", revision: 1, value: { providers: {} } }],
  })
  apply(context.ctx, { adapter: STUB_ADAPTER })
  await new Promise((resolve) => setTimeout(resolve, 150))
  for (const listener of context.listeners["settings/document-updated"] ?? []) listener("llm-pi-ai")
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual(credentials.calls.deleted, [])
})
