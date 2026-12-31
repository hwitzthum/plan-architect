import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { NextRequest } from "next/server";

import { proxy } from "@/proxy";

const PASSWORD = "correct-horse-bättery";
const original = { ...process.env };

function setEnv(values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else (process.env as Record<string, string>)[key] = value;
  }
}

afterEach(() =>
  setEnv({
    NODE_ENV: original.NODE_ENV,
    APP_PASSWORD: original.APP_PASSWORD,
  }),
);

function call(authorization?: string) {
  return proxy(
    new NextRequest("https://app.example/api/plan", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    }),
  );
}

const basic = (credentials: string) =>
  `Basic ${Buffer.from(credentials).toString("base64")}`;

test("requests without the right password never reach a route", async () => {
  setEnv({ NODE_ENV: "production", APP_PASSWORD: PASSWORD });
  for (const authorization of [
    undefined,
    basic("user:wrong"),
    basic(PASSWORD),
    "Basic %%%",
    `Bearer ${PASSWORD}`,
  ]) {
    const response = await call(authorization);
    assert.equal(response.status, 401, String(authorization));
    assert.match(response.headers.get("www-authenticate") ?? "", /^Basic /);
    assert.equal(response.headers.get("x-middleware-next"), null);
  }
});

test("the right password passes and keeps the nonce CSP", async () => {
  setEnv({ NODE_ENV: "production", APP_PASSWORD: PASSWORD });
  const response = await call(basic(`anyone:${PASSWORD}`));
  assert.equal(response.headers.get("x-middleware-next"), "1");
  assert.match(
    response.headers.get("content-security-policy") ?? "",
    /'nonce-/,
  );
});

test("production refuses everything when no usable password is set", async () => {
  for (const password of [undefined, "", "short"]) {
    setEnv({ NODE_ENV: "production", APP_PASSWORD: password });
    const response = await call(basic(`user:${password ?? ""}`));
    assert.equal(response.status, 503, String(password));
  }
});

test("local development needs no password", async () => {
  setEnv({ NODE_ENV: "development", APP_PASSWORD: undefined });
  assert.equal((await call()).headers.get("x-middleware-next"), "1");
});
