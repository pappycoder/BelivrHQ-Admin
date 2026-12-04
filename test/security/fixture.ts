import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { ControlStore } from "../../src/server/store";
import { AuthService } from "../../src/server/auth";
import { ActionService } from "../../src/server/actions";
import { hash, encrypt, passwordHash } from "../../src/server/crypto";
import { PROJECTS, type AdminConfig } from "../../src/server/config";
import type { State, Account, Session } from "../../src/server/types";
import type { DatabaseService } from "../../src/server/database";
export const password = "Synthetic dashboard test password 2026!";
export const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PX";
const encoded = passwordHash(password);
export function fixture(bootstrap = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "belivrhq-admin-test-")),
    key = randomBytes(32).toString("hex"),
    raw = randomBytes(32).toString("base64url");
  const config: AdminConfig = {
    root,
    stateDir: root,
    key,
    origin: "http://127.0.0.1:3102",
    cloud: false,
    storeURL: "",
    storeCA: "",
    backendRoot: "/nonexistent-backend",
    pgBin: "",
    application: {
      mailKey: "",
      mailFrom: "",
      serviceKeys: { live: "", staging: "" },
    },
    allowedTargets: ["staging", "live"],
    databases: {
      staging: {
        url: `postgresql://postgres:synthetic@db.${PROJECTS.staging}.supabase.co/postgres`,
        ca: "",
        ref: PROJECTS.staging,
      },
      live: {
        url: `postgresql://postgres:synthetic@db.${PROJECTS.live}.supabase.co/postgres`,
        ca: "",
        ref: PROJECTS.live,
      },
    },
  };
  const account: Account = {
    id: randomUUID(),
    email: "owner@example.test",
    name: "Synthetic Owner",
    role: "owner",
    environments: ["staging", "live"],
    password: encoded,
    secret,
    lastCounter: -1,
    recovery: [hash("synthetic-recovery-one"), hash("synthetic-recovery-two")],
    disabled: false,
    createdAt: new Date().toISOString(),
  };
  const session: Session = {
    id: hash(raw),
    accountId: account.id,
    environment: "staging",
    expiresAt: Date.now() + 900000,
    absoluteExpiresAt: Date.now() + 28800000,
    mfaAt: Date.now(),
    liveUntil: 0,
    createdAt: new Date().toISOString(),
  };
  const bootstrapToken = randomBytes(32).toString("base64url");
  const state: State = {
    version: 1,
    bootstrapHash: hash(bootstrapToken),
    bootstrapExpiresAt: Date.now() + 86400000,
    accounts: bootstrap ? [] : [account],
    sessions: bootstrap ? [] : [session],
    enrollments: [],
    invites: [],
    audit: [],
    jobs: [],
    challenges: [],
    attempts: {},
    observations: {},
    workerSeen: 0,
  };
  fs.writeFileSync(path.join(root, "admin-state.enc"), encrypt(state, key), {
    mode: 0o600,
  });
  const store = new ControlStore(config),
    auth = new AuthService(store);
  const calls: unknown[] = [];
  const db = {
    records: async (...args: unknown[]) => {
      calls.push(args);
      return { rows: [], environment: args[0] };
    },
    mutate: async (...args: unknown[]) => {
      calls.push(args);
      return { changed: 1 };
    },
    overview: async () => ({}),
    analytics: async () => ({}),
  } as unknown as DatabaseService;
  const actions = new ActionService(store, auth, db);
  return {
    config,
    store,
    auth,
    db,
    actions,
    raw,
    account,
    session,
    bootstrapToken,
    calls,
    services: { config, store, auth, db, actions },
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
