import { afterEach, expect, it, vi } from "vitest";
import { fixture } from "./fixture";
import { AuthService } from "../../src/server/auth";
import { adminInvitationMailer } from "../../src/server/admin-invitation-mailer";
const fixtures: ReturnType<typeof fixture>[] = [];
function setup() {
  const f = fixture();
  fixtures.push(f);
  return f;
}
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
});
it("sends only to the normalized invited address and preserves exactly the same private copy link", async () => {
  const f = setup();
  f.config.application.mailKey = "synthetic-mail-key";
  f.config.application.mailFrom = "BelivrHQ <invite@example.test>";
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({ id: "synthetic-message" }),
  );
  const auth = new AuthService(
    f.store,
    adminInvitationMailer(f.config, transport as typeof fetch),
  );
  const invitation = await auth.invite(await f.auth.actor(f.raw), {
    email: "Recipient@Example.test",
    role: "viewer",
    environments: ["staging"],
  });
  const payload = JSON.parse(transport.mock.calls[0][1]!.body as string);
  expect(payload.to).toEqual(["recipient@example.test"]);
  expect(payload.text).toContain(invitation.url);
  expect(payload.html).toContain("prefers-color-scheme:dark");
  expect(payload.html).toContain(invitation.url.replaceAll("&", "&amp;"));
  expect(payload.cc).toBeUndefined();
  expect(payload.bcc).toBeUndefined();
  expect(transport.mock.calls[0][0]).toBe("https://api.resend.com/emails");
  expect(
    (transport.mock.calls[0][1]!.headers as Record<string, string>)[
      "Idempotency-Key"
    ],
  ).toBe("belivrhq-admin-invitation/" + invitation.id);
  expect(invitation.delivery).toBe("accepted");
  expect(invitation.email).toBe("recipient@example.test");
  const state = await f.store.read();
  expect(JSON.stringify(state)).not.toContain(invitation.token);
  expect(state.audit.at(-1)).toMatchObject({
    action: "admin.invite.email",
    outcome: "accepted",
  });
});
for (const mode of ["unavailable", "rejected", "timeout"] as const) {
  it(`retains a usable copy link and truthful delivery result when email is ${mode}`, async () => {
    const f = setup();
    if (mode !== "unavailable") {
      f.config.application.mailKey = "synthetic";
      f.config.application.mailFrom = "invite@example.test";
    }
    const transport = vi.fn<typeof fetch>(async () => {
      if (mode === "timeout") throw Error("provider private credentials");
      return Response.json({ message: "provider rejected" }, { status: 503 });
    });
    const auth = new AuthService(
      f.store,
      adminInvitationMailer(f.config, transport as typeof fetch),
    );
    const result = await auth.invite(await f.auth.actor(f.raw), {
      email: "recipient@example.test",
      role: "viewer",
      environments: ["staging"],
    });
    expect(result.url).toContain("#invite=");
    expect(result.delivery).toBe(
      mode === "unavailable" ? "unavailable" : "unconfirmed",
    );
    expect(transport).toHaveBeenCalledTimes(mode === "unavailable" ? 0 : 1);
    expect(JSON.stringify(await f.store.read())).not.toContain(
      "provider private credentials",
    );
    const enrolled = await auth.enroll(
      {
        email: "recipient@example.test",
        name: "Recipient",
        password: "Synthetic secure invitation password!",
        token: result.token,
      },
      "test",
    );
    expect(enrolled.enrollment).toBeTruthy();
  });
}
it("does not send without owner/fresh-MFA authorization or grant an unassigned environment", async () => {
  const f = setup(),
    mail = vi.fn(async () => "accepted" as const),
    auth = new AuthService(f.store, mail);
  await f.store.mutate((s) => {
    s.accounts[0].environments = ["staging"];
  });
  await expect(
    auth.invite(await f.auth.actor(f.raw), {
      email: "recipient@example.test",
      role: "owner",
      environments: ["live"],
    }),
  ).rejects.toThrow(/environments/);
  await f.store.mutate((s) => {
    s.accounts[0].role = "viewer";
  });
  await expect(
    auth.invite(await f.auth.actor(f.raw), {
      email: "recipient@example.test",
      role: "viewer",
      environments: ["staging"],
    }),
  ).rejects.toThrow(/owner/);
  expect(mail).not.toHaveBeenCalled();
});
