import { test } from "node:test"
import assert from "node:assert/strict"

import { openExternal } from "../lib/open-browser.js"

const url = "https://auth.meta.com/oidc/device/?code=ABCD-EFGH&theme=dark"

test("openExternal hands an http(s) URL to the platform opener without a shell", () => {
  const calls = []
  const spawn = (command, args, options) => {
    calls.push({ command, args, options })
    return { on() {}, unref() {} }
  }
  assert.equal(openExternal(url, spawn), true)
  assert.equal(calls.length, 1)
  const call = calls[0]
  if (process.platform === "win32") {
    assert.equal(call.command, "rundll32.exe")
    assert.deepEqual(call.args, ["url.dll,FileProtocolHandler", url])
  } else if (process.platform === "darwin") {
    assert.equal(call.command, "open")
    assert.deepEqual(call.args, [url])
  } else {
    assert.equal(call.command, "xdg-open")
    assert.deepEqual(call.args, [url])
  }
  assert.equal(call.options.detached, true)
  assert.equal(call.options.stdio, "ignore")
  assert.equal(call.options.windowsHide, true)
})

test("openExternal refuses non-http URLs and a spawn that throws", () => {
  let called = false
  assert.equal(openExternal("javascript:alert(1)", () => { called = true }), false)
  assert.equal(openExternal("file:///etc/passwd", () => { called = true }), false)
  assert.equal(openExternal("https://", () => { called = true }), false)
  assert.equal(openExternal("https://auth.meta.com/\n--help", () => { called = true }), false)
  assert.equal(called, false)
  assert.equal(openExternal("https://auth.meta.com", () => { throw new Error("ENOENT") }), false)
})

test("openExternal keeps a spawn error listener and unrefs the child", () => {
  const events = []
  let unrefs = 0
  const child = {
    on(event, listener) {
      events.push({ event, listener })
    },
    unref() {
      unrefs += 1
    },
  }
  assert.equal(openExternal(url, () => child), true)
  assert.equal(unrefs, 1)
  assert.equal(events.length, 1)
  assert.equal(events[0].event, "error")
  assert.doesNotThrow(() => events[0].listener(new Error("opener missing")))
})
