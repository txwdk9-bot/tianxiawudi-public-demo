import assert from "node:assert/strict";
import test from "node:test";

import {
  bearerToken,
  constantTimeEqual,
  readJsonBody,
  readLimitedJsonResponse,
  sameOriginMutation,
  sanitizeSensitiveText,
  sanitizeStructuredValue,
  validIpAddress,
  validProxyEndpoint,
} from "../app/api/api-security.ts";

test("mutation origin checks accept same-origin requests and reject cross-origin or malformed origins", () => {
  assert.equal(
    sameOriginMutation(
      new Request("https://proxy.example.test/api/save", {
        headers: { Origin: "https://proxy.example.test" },
      }),
    ),
    true,
  );
  assert.equal(
    sameOriginMutation(
      new Request("https://proxy.example.test/api/save", {
        headers: { Origin: "https://evil.example.test" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOriginMutation(
      new Request("https://proxy.example.test/api/save", {
        headers: { Origin: "not a URL" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOriginMutation(new Request("https://proxy.example.test/api/save")),
    true,
  );
});

test("JSON body reader enforces media type, declared size, streamed size and valid JSON", async () => {
  const wrongType = await readJsonBody(
    new Request("https://proxy.example.test/api/save", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "{}",
    }),
    64,
  );
  assert.deepEqual(wrongType, {
    ok: false,
    status: 415,
    error: "请求内容必须使用 JSON 格式",
  });

  const declaredTooLarge = await readJsonBody(
    new Request("https://proxy.example.test/api/save", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "999",
      },
      body: "{}",
    }),
    64,
  );
  assert.equal(declaredTooLarge.ok, false);
  assert.equal(declaredTooLarge.status, 413);

  const streamedTooLarge = await readJsonBody(
    new Request("https://proxy.example.test/api/save", {
      method: "POST",
      headers: { "content-type": "application/problem+json; charset=utf-8" },
      body: JSON.stringify({ text: "x".repeat(200) }),
    }),
    32,
  );
  assert.equal(streamedTooLarge.ok, false);
  assert.equal(streamedTooLarge.status, 413);

  const malformed = await readJsonBody(
    new Request("https://proxy.example.test/api/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{broken",
    }),
    64,
  );
  assert.equal(malformed.ok, false);
  assert.equal(malformed.status, 400);

  const accepted = await readJsonBody(
    new Request("https://proxy.example.test/api/save", {
      method: "POST",
      headers: { "content-type": "application/vnd.test+json" },
      body: JSON.stringify({ ok: true, count: 3 }),
    }),
    64,
  );
  assert.deepEqual(accepted, {
    ok: true,
    value: { ok: true, count: 3 },
  });
});

test("limited JSON response refuses dishonest or oversized upstream payloads", async () => {
  const accepted = await readLimitedJsonResponse(
    new Response(JSON.stringify({ ip: "198.51.100.10" }), {
      headers: { "content-type": "application/json" },
    }),
    64,
  );
  assert.deepEqual(accepted, { ip: "198.51.100.10" });

  const declaredTooLarge = await readLimitedJsonResponse(
    new Response("{}", { headers: { "content-length": "9999" } }),
    64,
  );
  assert.equal(declaredTooLarge, null);

  const streamedTooLarge = await readLimitedJsonResponse(
    new Response(JSON.stringify({ data: "x".repeat(200) })),
    32,
  );
  assert.equal(streamedTooLarge, null);

  const malformed = await readLimitedJsonResponse(
    new Response("{broken"),
    64,
  );
  assert.equal(malformed, null);
});

test("bearer parsing and constant-time equality reject malformed or oversized credentials", async () => {
  assert.equal(
    bearerToken(
      new Request("https://proxy.example.test", {
        headers: { authorization: "Bearer safe-token_123" },
      }),
    ),
    "safe-token_123",
  );
  assert.equal(
    bearerToken(
      new Request("https://proxy.example.test", {
        headers: { authorization: "Basic unsafe" },
      }),
    ),
    "",
  );
  assert.equal(
    bearerToken(
      new Request("https://proxy.example.test", {
        headers: { authorization: `Bearer ${"x".repeat(257)}` },
      }),
    ),
    "",
  );
  assert.equal(await constantTimeEqual("same", "same"), true);
  assert.equal(await constantTimeEqual("same", "different"), false);
});

test("text and structured sanitizers recursively remove secret values and credential URLs", () => {
  const text = sanitizeSensitiveText(
    "https://demo:secret@proxy.example.test:823 token=abc Bearer xyz password='hunter2'",
  );
  assert.doesNotMatch(text, /demo:secret|token=abc|Bearer xyz|hunter2/);
  assert.match(text, /https:\/\/\[已隐藏\]@proxy\.example\.test:823/);
  assert.match(text, /token=\[已隐藏\]/);
  assert.match(text, /Bearer \[已隐藏\]/);
  assert.match(text, /password=\[已隐藏\]/);

  const clean = sanitizeStructuredValue({
    result: {
      token: "private-token",
      password: "private-password",
      url: "socks5://user:pass@example.test:824",
      nested: [{ Authorization: "Bearer very-private", safe: 42 }],
    },
    constructor: "must not be copied",
  });
  assert.deepEqual(clean, {
    result: {
      token: "[已隐藏]",
      password: "[已隐藏]",
      url: "socks5://[已隐藏]@example.test:824",
      nested: [{ Authorization: "[已隐藏]", safe: 42 }],
    },
  });
  assert.doesNotMatch(JSON.stringify(clean), /private|user:pass/);
});

test("proxy endpoint and IP validators reject control characters and invalid addresses", () => {
  assert.equal(
    validProxyEndpoint({
      protocol: "socks5h",
      host: "gw.example.test",
      port: 824,
      username: "safe-user",
      password: "safe-password",
    }),
    true,
  );
  assert.equal(
    validProxyEndpoint({
      protocol: "socks5",
      host: "gw.example.test",
      port: 824,
    }),
    false,
  );
  assert.equal(
    validProxyEndpoint({
      protocol: "https",
      host: "gw.example.test\nattacker",
      port: 824,
    }),
    false,
  );
  assert.equal(
    validProxyEndpoint({
      protocol: "https",
      host: "gw.example.test",
      port: 70000,
    }),
    false,
  );

  assert.equal(validIpAddress("198.51.100.10"), true);
  assert.equal(validIpAddress("999.51.100.10"), false);
  assert.equal(validIpAddress("2001:db8::1"), true);
  assert.equal(validIpAddress("2001:::1"), false);
  assert.equal(validIpAddress("not-an-ip"), false);
});
