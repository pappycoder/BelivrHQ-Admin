import { it, expect, afterEach, vi } from "vitest";
import { fixture } from "./fixture";
import {
  ApplicationSuperusers,
  APPROVAL_EMAIL,
  type ApplicationRegistration,
  type ApprovalMailer,
} from "../../src/server/application-superusers";
import { ActionService, type Action } from "../../src/server/actions";
import { approvalMailer } from "../../src/server/application-provisioner";
import { AdminError } from "../../src/server/errors";
import { decrypt } from "../../src/server/crypto";
import fs from "node:fs";
import path from "node:path";
const registrations: ApplicationRegistration = {
  email: "new-superuser@example.test",
  firstName: "ApprovalApplicant",
  lastName: "Applicant",
  phone: "",
  churchMode: "new",
  churchName: "Synthetic church",
};
const fixtures: ReturnType<typeof fixture>[] = [];
afterEach(() => {
  for (const f of fixtures.splice(0)) f.cleanup();
  vi.restoreAllMocks();
});
async function setup() {
  const f = fixture();
  fixtures.push(f);
  let code = "";
  const mail = vi.fn<ApprovalMailer>(async (input) => {
      code = input.code;
    }),
    provision = vi.fn(async () => ({
      profileId: "11111111-1111-4111-8111-111111111111",
      churchId: "22222222-2222-4222-8222-222222222222",
      branchId: "33333333-3333-4333-8333-333333333333",
      role: "super_admin" as const,
      invitationSent: true,
    }));
  const users = new ApplicationSuperusers(f.store, mail, provision),
    actions = new ActionService(f.store, f.auth, f.db, users),
    actor = await f.auth.actor(f.raw);
  async function action(name: Action, payload: unknown) {
    const c = await actions.prepare(actor, name, payload);
    return actions.execute(actor, {
      id: c.id,
      phrase: c.phrase,
      action: name,
      payload,
    });
  }
  return {
    ...f,
    actor,
    users,
    actions,
    mail,
    provision,
    code: () => code,
    action,
  };
}
it("sends approval before provisioning and stores no applicant fields, password or raw code in control state", async () => {
  const f = await setup();
  const result = await f.action("application-superuser-request", registrations);
  const approval = result.result as { approvalId: string };
  expect(f.mail).toHaveBeenCalledTimes(1);
  expect(f.provision).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toContain(f.code());
  expect(JSON.stringify(result)).toContain(APPROVAL_EMAIL);
  const state = decrypt(
    fs.readFileSync(path.join(f.config.stateDir, "admin-state.enc")),
    f.config.key,
  );
  const serialized = JSON.stringify(state);
  for (const value of [
    registrations.email,
    registrations.firstName,
    registrations.churchName!,
    f.code(),
  ])
    expect(serialized).not.toContain(value);
  expect(approval.approvalId).toBeTruthy();
});
it("requires owner access and current MFA before sending or completing", async () => {
  for (const role of ["viewer", "operator"] as const) {
    const f = await setup();
    await f.store.mutate((s) => {
      s.accounts[0].role = role;
    });
    const actor = await f.auth.actor(f.raw);
    await expect(
      f.actions.prepare(actor, "application-superuser-request", registrations),
    ).rejects.toThrow();
    await expect(f.users.request(actor, registrations)).rejects.toThrow(
      /owner/,
    );
    expect(f.mail).not.toHaveBeenCalled();
  }
  const f = await setup();
  await f.store.mutate((s) => {
    s.sessions[0].mfaAt = 0;
  });
  await expect(f.users.request(f.actor, registrations)).rejects.toThrow(/MFA/);
  expect(f.mail).not.toHaveBeenCalled();
});
it("requires typed confirmation and refuses direct malformed role/auth-mode promotion", async () => {
  const f = await setup(),
    c = await f.actions.prepare(
      f.actor,
      "application-superuser-request",
      registrations,
    );
  await expect(
    f.actions.execute(f.actor, {
      id: c.id,
      phrase: "wrong",
      action: "application-superuser-request",
      payload: registrations,
    }),
  ).rejects.toThrow(/does not match/);
  await expect(
    f.users.request(f.actor, {
      ...registrations,
      role: "church_admin",
      authMode: "existing",
    }),
  ).rejects.toThrow();
  expect(f.mail).not.toHaveBeenCalled();
});
it("persists incorrect attempts and locks at five without creating Auth or profile data", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations),
    wrong = f.code() === "0000000000" ? "1111111111" : "0000000000";
  for (let i = 0; i < 5; i++)
    await expect(
      f.users.complete(f.actor, {
        approvalId: approval.approvalId,
        code: wrong,
        registration: registrations,
      }),
    ).rejects.toThrow(/incorrect/);
  const entry = (await f.store.read()).superuserApprovals![0];
  expect(entry.attempts).toBe(5);
  expect(entry.status).toBe("locked");
  await expect(
    f.users.complete(f.actor, {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    }),
  ).rejects.toThrow(/expired, used/);
  expect(f.provision).not.toHaveBeenCalled();
});
it("binds approval to the exact data, selected database and requesting session", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations),
    input = {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    };
  await expect(
    f.users.complete(f.actor, {
      ...input,
      registration: { ...registrations, email: "other@example.test" },
    }),
  ).rejects.toThrow(/does not match/);
  await f.store.mutate((s) => {
    s.sessions[0].environment = "live";
    s.sessions[0].liveUntil = Date.now() + 60000;
  });
  await expect(
    f.users.complete(
      { ...f.actor, session: { ...f.actor.session, environment: "live" } },
      input,
    ),
  ).rejects.toThrow(/does not match/);
  expect(f.provision).not.toHaveBeenCalled();
});
it("rejects expired approvals and failed mail delivery without invoking provisioning", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations);
  await f.store.mutate((s) => {
    s.superuserApprovals![0].expiresAt = 0;
  });
  await expect(
    f.users.complete(f.actor, {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    }),
  ).rejects.toThrow(/expired/);
  const g = await setup();
  g.mail.mockRejectedValueOnce(Error("private provider details"));
  await expect(g.users.request(g.actor, registrations)).rejects.toThrow(
    /email could not be confirmed/,
  );
  expect((await g.store.read()).superuserApprovals![0].status).toBe("failed");
  expect(g.provision).not.toHaveBeenCalled();
});
it("provisions exactly once only after valid approval, fresh MFA and typed confirmation", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations),
    payload = {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    };
  await f.action("application-superuser-complete", payload);
  expect(f.provision).toHaveBeenCalledExactlyOnceWith(registrations, "staging");
  await expect(f.users.complete(f.actor, payload)).rejects.toThrow(
    /expired, used/,
  );
  const state = await f.store.read();
  expect(state.superuserApprovals![0].status).toBe("succeeded");
  expect(
    state.audit.some(
      (a) =>
        a.action === "application-superuser.provision" &&
        a.outcome === "success",
    ),
  ).toBe(true);
});
it("requires live unlock as well as approval and never substitutes the other database", async () => {
  const f = await setup();
  await f.store.mutate((s) => {
    s.sessions[0].environment = "live";
  });
  const actor = await f.auth.actor(f.raw),
    approval = await f.users.request(actor, registrations),
    payload = {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    };
  await expect(f.users.complete(actor, payload)).rejects.toThrow(
    /Live writes are locked/,
  );
  expect(f.provision).not.toHaveBeenCalled();
  await f.store.mutate((s) => {
    s.sessions[0].liveUntil = Date.now() + 60000;
  });
  await f.users.complete(actor, payload);
  expect(f.provision).toHaveBeenCalledExactlyOnceWith(registrations, "live");
});
it("blocks replay and further writes after an uncertain provisioning failure", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations),
    payload = {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    };
  f.provision.mockRejectedValueOnce(Error("network failure"));
  await expect(f.users.complete(f.actor, payload)).rejects.toThrow(
    /needs review/,
  );
  await expect(f.users.complete(f.actor, payload)).rejects.toThrow(
    /needs review/,
  );
  await expect(
    f.action("create", {
      table: "public.members",
      values: { name: "blocked" },
    }),
  ).rejects.toThrow(/review/);
  expect(f.provision).toHaveBeenCalledTimes(1);
});
it("does not block future registrations when provisioning verifiably made no lasting account", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations);
  f.provision.mockRejectedValueOnce(
    new AdminError(503, "refused", "PROVISIONING_UNCHANGED"),
  );
  await expect(
    f.users.complete(f.actor, {
      approvalId: approval.approvalId,
      code: f.code(),
      registration: registrations,
    }),
  ).rejects.toThrow(/refused/);
  expect((await f.store.read()).superuserApprovals![0].status).toBe("failed");
});
it("rate-limits email requests before invoking the provider again", async () => {
  const f = await setup();
  await f.users.request(f.actor, registrations);
  await expect(f.users.request(f.actor, registrations)).rejects.toThrow(
    /Wait one minute/,
  );
  expect(f.mail).toHaveBeenCalledTimes(1);
});
it("sends exclusively to the fixed admin mailbox through the existing provider with no password", async () => {
  const f = await setup();
  f.config.backendRoot = process.cwd();
  fs.mkdirSync(path.join(f.config.root, "scripts/ops"), { recursive: true });
  fs.writeFileSync(path.join(f.config.root, "scripts/ops/backend.cjs"), "");
  f.config.backendRoot = f.config.root;
  f.config.application = {
    mailKey: "synthetic-mail-key",
    mailFrom: "BelivrHQ <no-reply@example.test>",
    serviceKeys: { staging: "synthetic-service-key", live: "" },
  };
  const transport = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify({ id: "synthetic-mail" }), { status: 200 }),
  );
  await approvalMailer(
    f.config,
    transport,
  )({
    id: "approval-id",
    code: "0123456789",
    registration: registrations,
    environment: "staging",
    expiresAt: Date.now() + 60000,
  });
  const [url, request] = transport.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails");
  const sent = JSON.parse(request!.body as string);
  expect(sent.to).toEqual([APPROVAL_EMAIL]);
  expect(sent.text).toContain("0123456789");
  expect(sent.text).not.toContain("Unique synthetic password 2026!");
  expect(request!.headers).toHaveProperty(
    "Idempotency-Key",
    "belivrhq-application-superuser/approval-id",
  );
});

it("local provisioning adapter pins TLS, project, new-account mode and super_admin role", async () => {
  const f = await setup();
  f.config.backendRoot = f.config.root;
  f.config.application = {
    mailKey: "synthetic-mail",
    mailFrom: "test@example.test",
    serviceKeys: {
      staging: "synthetic-stage-service",
      live: "synthetic-live-service",
    },
  };
  const capture = path.join(f.config.root, "capture.json");
  function module(name: string, source: string) {
    const file = path.join(f.config.root, "node_modules", name, "index.js");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source);
  }
  fs.mkdirSync(path.join(f.config.root, "scripts/ops"), { recursive: true });
  module(
    "@prisma/adapter-pg",
    "exports.PrismaPg=class {constructor(options){this.options=options}};",
  );
  module(
    "@prisma/client",
    "exports.PrismaClient=class {constructor(options){this.options=options}async $disconnect(){}};",
  );
  module(
    "@supabase/supabase-js",
    `exports.createClient=(url,key)=>({auth:{admin:{async createUser(){return {data:{user:{id:'synthetic'}}}},async generateLink(){return {data:{user:{id:"synthetic",email:"new-superuser@example.test"},properties:{hashed_token:"a".repeat(64)}}}},async deleteUser(){return {error:null}},url,key}}});`,
  );
  fs.writeFileSync(
    path.join(f.config.root, "scripts/ops/backend.cjs"),
    `exports.provisionAdmin=async(db,auth,input)=>{await auth.createUser({email:input.email,password:input.password});require('node:fs').writeFileSync(${JSON.stringify(capture)},JSON.stringify({options:db.options.adapter.options,input}));return {profileId:'profile',churchId:'church',branchId:'branch',role:input.role}};`,
  );
  const { applicationProvisioner } =
    await import("../../src/server/application-provisioner");
  const transport = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify({ id: "synthetic-invitation-mail" }), {
        status: 200,
      }),
  );
  const runtime = async () => {
    const requireBackend = process
      .getBuiltinModule("module")
      .createRequire(path.join(f.config.root, "package.json"));
    return {
      engine: requireBackend("./scripts/ops/backend.cjs"),
      PrismaClient: requireBackend("@prisma/client").PrismaClient,
      PrismaPg: requireBackend("@prisma/adapter-pg").PrismaPg,
      createClient: requireBackend("@supabase/supabase-js").createClient,
    };
  };
  f.config.cloud = true;
  const result = await applicationProvisioner(
    f.config,
    transport,
    runtime,
  )(registrations, "staging");
  expect(result.invitationSent).toBe(true);
  const message = JSON.parse(transport.mock.calls[0][1]!.body as string);
  expect(message.to).toEqual([registrations.email]);
  const link = new URL(
    message.text
      .split("\n")
      .find((line: string) => line.startsWith("https://")),
  );
  expect(link.origin).toBe("https://staging.belivrhq.com");
  expect(link.searchParams.get("token_hash")).toBeNull();
  expect(link.hash).toContain("token_hash=");
  expect(JSON.stringify(result)).not.toContain("a".repeat(64));
  const captured = JSON.parse(fs.readFileSync(capture, "utf8"));
  expect(captured.options.ssl.rejectUnauthorized).toBe(true);
  expect(captured.options.host).toContain("knmlbctuukwsrxdwndst");
  expect(captured.input.role).toBe("super_admin");
  expect(captured.input.authMode).toBe("new");
  expect(captured.input.authId).toBe("");
  expect(captured.input.password.length).toBeGreaterThan(60);
  expect(JSON.stringify(message)).not.toContain(captured.input.password);
});

it("refuses a caller-supplied password in the invitation-only registration contract", async () => {
  const f = await setup();
  await expect(
    f.users.request(f.actor, {
      ...registrations,
      password: "Owner must not choose this password 2026!",
    }),
  ).rejects.toThrow();
  expect(f.mail).not.toHaveBeenCalled();
});

it("keeps verified account creation consumed when only invitation delivery needs review", async () => {
  const f = await setup(),
    approval = await f.users.request(f.actor, registrations);
  f.provision.mockResolvedValueOnce({
    profileId: "11111111-1111-4111-8111-111111111111",
    churchId: "22222222-2222-4222-8222-222222222222",
    branchId: "33333333-3333-4333-8333-333333333333",
    role: "super_admin",
    invitationSent: false,
  });
  const payload = {
    approvalId: approval.approvalId,
    code: f.code(),
    registration: registrations,
  };
  const result = await f.users.complete(f.actor, payload);
  expect(result.invitationSent).toBe(false);
  expect(result.message).toContain("Do not register it again");
  await expect(f.users.complete(f.actor, payload)).rejects.toThrow(
    /expired, used/,
  );
  expect(f.provision).toHaveBeenCalledTimes(1);
  expect(
    (await f.store.read()).audit.some(
      (a) =>
        a.action === "application-superuser.invitation" &&
        a.outcome === "delivery-review",
    ),
  ).toBe(true);
});
