import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BackupService } from "./backups";
import { loadConfig } from "./config";
import { AdminError, ensure } from "./errors";
import { ControlStore } from "./store";
import { AuthService, publicAccount, publicSession } from "./auth";
import { DatabaseService } from "./database";
import { ActionService, actionSchema } from "./actions";
let singleton: ReturnType<typeof services> | undefined;
function services() {
  const config = loadConfig(),
    store = new ControlStore(config),
    auth = new AuthService(store),
    db = new DatabaseService(config);
  return {
    config,
    store,
    auth,
    db,
    actions: new ActionService(store, auth, db),
  };
}
export function getServices() {
  return (singleton ||= services());
}
const cookie = "belivrhq_admin_session";
const noStore = {
  "Cache-Control": "private, no-store, max-age=0",
  Pragma: "no-cache",
  "X-Content-Type-Options": "nosniff",
};
function response(data: unknown, status = 200) {
  ensure(
    Buffer.byteLength(JSON.stringify(data), "utf8") <= 3 * 1024 * 1024,
    "The result is too large. Reduce the page size or refine your filters before exporting.",
    413,
  );
  return NextResponse.json(
    { success: true, data },
    { status, headers: noStore },
  );
}
function sessionResponse(
  data: { token: string; session: unknown },
  origin: string,
) {
  const r = response({ session: data.session });
  r.cookies.set(cookie, data.token, {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "strict",
    path: "/api/admin",
    maxAge: 15 * 60,
  });
  return r;
}
async function body(request: NextRequest) {
  ensure(
    request.headers.get("content-type")?.split(";")[0] === "application/json",
    "Send an application/json request.",
    415,
  );
  ensure(
    Number(request.headers.get("content-length") || 0) <= 65536,
    "Request exceeds its supported size.",
    413,
  );
  const reader = request.body?.getReader();
  ensure(reader, "A request body is required.");
  let text = "",
    size = 0;
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        throw new AdminError(413, "Request exceeds its supported size.");
      }
      text += decoder.decode(result.value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } catch (e) {
    if (e instanceof AdminError) throw e;
    throw new AdminError(400, "Invalid JSON request.");
  }
}
export async function handle(
  request: NextRequest,
  path: string[],
  injected?: ReturnType<typeof getServices>,
) {
  try {
    const { config, store, auth, db, actions } = injected || getServices();
    const expected = new URL(config.origin);
    ensure(
      request.headers.get("host") === expected.host,
      "Use the configured dashboard origin.",
      403,
    );
    const origin = request.headers.get("origin");
    ensure(
      !origin || origin === config.origin,
      "Cross-origin dashboard requests are refused.",
      403,
    );
    ensure(
      request.headers.get("sec-fetch-site") !== "cross-site",
      "Cross-site dashboard requests are refused.",
      403,
    );
    if (request.method !== "GET")
      ensure(
        origin === config.origin &&
          request.headers.get("x-admin-request") === "1",
        "A same-origin administrative request is required.",
        403,
      );
    const route = path.join("/");
    if (request.method === "GET" && route === "status")
      return response(await auth.status());
    if (
      request.method === "POST" &&
      ["auth/enroll", "auth/activate", "auth/login"].includes(route)
    ) {
      const input = await body(request),
        network = "dashboard";
      if (route === "auth/enroll")
        return response(await auth.enroll(input, network));
      return sessionResponse(
        route === "auth/activate"
          ? await auth.activate(input, network)
          : await auth.login(input, network),
        config.origin,
      );
    }
    const actor = await auth.actor(request.cookies.get(cookie)?.value);
    if (route !== "session" && route !== "auth/logout")
      ensure(
        request.headers.get("x-admin-environment") ===
          actor.session.environment,
        "The selected environment changed. Reload your dashboard before continuing.",
        409,
      );
    if (request.method === "GET") {
      if (route === "session")
        return response({
          ...publicSession(actor),
          availableEnvironments: actor.account.environments.filter((v) =>
            config.allowedTargets.includes(v),
          ),
        });
      if (route === "overview") {
        const current = await db.overview(actor.session.environment);
        await store.mutate((state) => {
          const observations =
            state.observations[actor.session.environment] || [];
          if (
            !observations.length ||
            Date.parse(String(observations.at(-1)?.at)) < Date.now() - 60000
          ) {
            const { tables, activity, limitations, ...sample } = current;
            void tables;
            void activity;
            void limitations;
            observations.push(sample);
            state.observations[actor.session.environment] =
              observations.slice(-2880);
          }
        });
        const state = await store.read();
        return response({
          ...current,
          observations: state.observations[actor.session.environment] || [],
        });
      }
      if (route === "catalog")
        return response(await db.catalog(actor.session.environment));
      if (route === "analytics")
        return response(
          await db.analytics(
            actor.session.environment,
            z
              .string()
              .min(1)
              .max(200)
              .parse(request.nextUrl.searchParams.get("table")),
          ),
        );
      if (route === "administrators") {
        auth.owner(actor);
        const state = await store.read();
        return response({
          accounts: state.accounts.map(publicAccount),
          invites: state.invites.map((i) => ({
            id: i.id,
            email: i.email,
            role: i.role,
            environments: i.environments,
            expiresAt: i.expiresAt,
            used: i.used,
          })),
        });
      }
      if (route === "audit") {
        auth.owner(actor);
        const state = await store.read();
        return response({
          rows: state.audit.slice(-500).reverse(),
          total: state.audit.length,
        });
      }
      if (route === "backups")
        return response(await new BackupService(store, auth).list(actor));
      if (route === "jobs") {
        auth.owner(actor);
        const state = await store.read();
        return response({
          rows: state.jobs.slice(-100).reverse(),
          workerOnline: state.workerSeen > Date.now() - 30000,
          workerSeen: state.workerSeen,
          source: "live",
          destination: "staging",
        });
      }
    }
    if (request.method === "POST") {
      if (route === "backups/download") {
        const input = z
          .object({
            id: z.string().uuid(),
            expiresAt: z.number().int().positive(),
            signature: z.string().max(128),
            index: z.number().int().min(0).max(31),
          })
          .strict()
          .parse(await body(request));
        return response(
          await new BackupService(store, auth).chunk(actor, input),
        );
      }
      if (route === "auth/logout") {
        await auth.logout(actor);
        const r = response({ signedOut: true });
        r.cookies.set(cookie, "", {
          path: "/api/admin",
          httpOnly: true,
          sameSite: "strict",
          secure: config.origin.startsWith("https:"),
          maxAge: 0,
        });
        return r;
      }
      if (route === "auth/verify") {
        await auth.stepUp(actor, await body(request));
        const r = response({ verified: true });
        r.cookies.set(cookie, request.cookies.get(cookie)!.value, {
          path: "/api/admin",
          httpOnly: true,
          sameSite: "strict",
          secure: config.origin.startsWith("https:"),
          maxAge: 15 * 60,
        });
        return r;
      }
      if (route === "confirmations") {
        const input = z
          .object({ action: actionSchema, payload: z.unknown() })
          .strict()
          .parse(await body(request));
        return response(
          await actions.prepare(actor, input.action, input.payload),
        );
      }
      if (route === "actions")
        return response(await actions.execute(actor, await body(request)));
    }
    throw new AdminError(404, "Dashboard endpoint not found.");
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    const databaseMessages: Record<string, [number, string]> = {
      "23505": [409, "A record already uses a value that must be unique."],
      "23503": [
        409,
        "A referenced record is missing, or other records still depend on the selected record.",
      ],
      "23502": [400, "A required database field is missing."],
      "23514": [400, "The record does not satisfy a database validation rule."],
      "22P02": [400, "A field has an invalid database type or value."],
      "57014": [
        503,
        "The query timed out. Narrow your filters or check database load before trying again.",
      ],
    };
    if (!(error instanceof AdminError) && databaseMessages[code]) {
      const [status, text] = databaseMessages[code];
      error = new AdminError(status, text, "DATABASE_VALIDATION");
    }
    const known = error instanceof AdminError ? error : null;
    const status = known
      ? known.status
      : error instanceof z.ZodError
        ? 400
        : 503;
    const message = known
      ? known.message
      : error instanceof z.ZodError
        ? "Some fields are invalid. Review the field types and required values."
        : "The operation is unavailable. Check local configuration, database connectivity and private control-state access. Provider details were not exposed.";
    return NextResponse.json(
      {
        success: false,
        error: { code: known ? known.code : "OPERATION_UNAVAILABLE", message },
      },
      { status, headers: noStore },
    );
  }
}
