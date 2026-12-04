import { it, expect, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { fixture, password } from "./fixture";
import { handle } from "../../src/server/http";
const fixtures: ReturnType<typeof fixture>[] = [];
function setup() {
  const f = fixture();
  fixtures.push(f);
  return f;
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
});
function req(
  f: ReturnType<typeof fixture>,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return new NextRequest(f.config.origin + "/api/admin/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host: "127.0.0.1:3102",
      cookie: "belivrhq_admin_session=" + f.raw,
      "x-admin-environment": "staging",
      ...(body !== undefined
        ? {
            origin: f.config.origin,
            "content-type": "application/json",
            "x-admin-request": "1",
          }
        : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
it("denies unauthenticated data reads and rejects church tokens", async () => {
  const f = setup();
  for (const cookie of ["", "belivrhq_admin_session=super_admin"]) {
    const r = await handle(
      req(f, "overview", undefined, { cookie }),
      ["overview"],
      f.services,
    );
    expect(r.status).toBe(401);
  }
  expect(f.calls).toHaveLength(0);
});
it("rejects cross-origin, cross-site and Host-rebinding attempts before actions", async () => {
  const f = setup();
  for (const headers of [
    { origin: "https://attacker.example" },
    { host: "attacker.example" },
    { "sec-fetch-site": "cross-site" },
    { origin: "" },
    { "x-admin-request": "" },
  ] as Record<string, string>[]) {
    const r = await handle(
      req(
        f,
        "confirmations",
        { action: "read", payload: { table: "public.members" } },
        headers,
      ),
      ["confirmations"],
      f.services,
    );
    expect(r.status).toBe(403);
  }
  expect(f.calls).toHaveLength(0);
});
it("refuses stale tabs with a mismatched environment header", async () => {
  const f = setup();
  const r = await handle(
    req(f, "overview", undefined, { "x-admin-environment": "live" }),
    ["overview"],
    f.services,
  );
  expect(r.status).toBe(409);
});
it("sets HttpOnly, SameSite Strict cookies, keeps tokens out of responses and prevents caching", async () => {
  const f = setup();
  const r = await handle(
    req(f, "auth/login", {
      email: f.account.email,
      password,
      code: "synthetic-recovery-one",
    }),
    ["auth", "login"],
    f.services,
  );
  expect(r.status).toBe(200);
  const cookie = r.headers.get("set-cookie")!;
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toMatch(/SameSite=strict/i);
  expect(cookie).toContain("Path=/api/admin");
  expect(r.headers.get("cache-control")).toContain("no-store");
  const result = await r.json();
  expect(result.data.token).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain(f.account.password);
  expect(JSON.stringify(result)).not.toContain(f.account.secret);
});
it("limits request size and content type and does not execute arbitrary endpoints", async () => {
  const f = setup();
  const large = await handle(
    req(
      f,
      "confirmations",
      { payload: "x".repeat(70000) },
      { "content-length": "70000" },
    ),
    ["confirmations"],
    f.services,
  );
  expect(large.status).toBe(413);
  const media = await handle(
    req(f, "confirmations", {}, { "content-type": "text/plain" }),
    ["confirmations"],
    f.services,
  );
  expect(media.status).toBe(415);
  const unknown = await handle(
    req(f, "sql", { query: "DROP TABLE public.members" }),
    ["sql"],
    f.services,
  );
  expect(unknown.status).toBe(404);
  expect(f.calls).toHaveLength(0);
});
