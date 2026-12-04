#!/usr/bin/env node
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const { parse } = require("dotenv");
const root = path.resolve(__dirname, ".."),
  file = path.join(root, ".env.vercel.json");
const blocked = new Set([
  "prj_YRk2tzdbC5c5K9cUpjNMvHzN58YU",
  "prj_1xtdjVDsLriFMkG69dCWd2RUnoLi",
  "prj_DBujHySky7Y00HCzQ3C0THhDqNwf",
  "prj_hj3RJT8GwMsDNnnPxFiKYqg2ZHaq",
]);
const publicNames = new Set([
  "ADMIN_ORIGIN",
  "ADMIN_ENVIRONMENTS",
  "ADMIN_STATE_DIR",
  "ADMIN_CONTROL_CA_FILE",
  "LIVE_CA_FILE",
  "STAGING_CA_FILE",
  "NODE_ENV",
]);
function check(value, message) {
  if (!value) throw Error(message);
}
function read() {
  check(fs.existsSync(file), "Run npm run admin:init first.");
  const s = fs.lstatSync(file);
  check(
    s.isFile() && !s.isSymbolicLink() && !(s.mode & 0o077),
    "Keep canonical configuration private (0600), without symlinks.",
  );
  const data = JSON.parse(fs.readFileSync(file));
  check(
    data.shared && data.preview && data.production,
    "Expected shared, preview and production configuration scopes.",
  );
  return data;
}
function plan(data, target) {
  check(
    ["preview", "production"].includes(target),
    "Use preview or production.",
  );
  return Object.entries({ ...data.shared, ...data[target] })
    .filter(
      ([name]) =>
        !(target === "preview" && name.startsWith("LIVE_")) &&
        !["BACKEND_COPY_ROOT", "POSTGRES_BIN", "ADMIN_STATE_DIR"].includes(
          name,
        ),
    )
    .map(([name, value]) => {
      check(
        /^[A-Z][A-Z0-9_]*$/.test(name),
        "Invalid environment variable name.",
      );
      check(
        !name.startsWith("NEXT_PUBLIC_"),
        "Admin credentials and configuration must stay server-side.",
      );
      const text = Array.isArray(value)
        ? JSON.stringify(value)
        : String(value ?? "");
      check(
        text !== "[SENSITIVE]" && text !== "[ENCRYPTED]",
        "Never push a redacted placeholder as a credential.",
      );
      check(
        !/[\r\n]/.test(text),
        "Use a single-line representation for values.",
      );
      return {
        name,
        value: text,
        type: publicNames.has(name) ? "config" : "secret",
        source: Object.hasOwn(data[target], name) ? target : "shared",
      };
    });
}
function profile() {
  const profile = JSON.parse(
    fs.readFileSync(path.join(root, "config/releases.json")),
  ).primary;
  check(
    /^prj_[A-Za-z0-9]+$/.test(profile?.projectId || "") &&
      /^team_[A-Za-z0-9]+$/.test(profile?.orgId || "") &&
      !blocked.has(profile.projectId),
    "Configure this Admin project’s own reviewed Vercel IDs. Existing or legacy app identities are forbidden.",
  );
  return profile;
}
function cli(args, input) {
  const r = spawnSync("vercel", args, {
    cwd: root,
    input,
    encoding: "utf8",
    shell: false,
    timeout: 120000,
    maxBuffer: 4 * 1024 * 1024,
  });
  check(
    !r.error && r.status === 0,
    "Vercel environment operation failed; provider output and values were suppressed. Check your login, Admin project identity and permissions.",
  );
  return r.stdout;
}
function backup() {
  const dir = path.join(root, ".ops/env-backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = path.join(dir, "env-" + Date.now() + ".json");
  fs.writeFileSync(name, fs.readFileSync(file), { flag: "wx", mode: 0o600 });
}
function main(args) {
  if (args[0] === "init") {
    const r = spawnSync(
      process.execPath,
      [path.join(__dirname, "init-admin.cjs")],
      { stdio: "inherit", shell: false },
    );
    process.exitCode = r.status || 0;
    return;
  }
  const data = read(),
    pull = args[0] === "pull",
    target = pull
      ? args[1]
      : args.find((x) => ["preview", "production", "all"].includes(x)) || "all",
    targets = target === "all" ? ["preview", "production"] : [target];
  check(
    targets.every((t) => ["preview", "production"].includes(t)),
    "Use preview, production or all.",
  );
  if (!pull && !args.includes("--apply")) {
    console.log(
      JSON.stringify(
        targets.map((target) => ({
          target,
          entries: plan(data, target).map(({ name, type, source }) => ({
            name,
            type,
            source,
          })),
          applied: false,
        })),
        null,
        2,
      ),
    );
    return;
  }
  const reviewed = profile();
  const link = path.join(root, ".vercel/project.json");
  if (fs.existsSync(link)) {
    const previous = JSON.parse(fs.readFileSync(link));
    check(
      previous.projectId === reviewed.projectId &&
        previous.orgId === reviewed.orgId,
      "The linked Vercel project differs from this Admin project.",
    );
  } else {
    fs.mkdirSync(path.dirname(link), { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      link,
      JSON.stringify({ projectId: reviewed.projectId, orgId: reviewed.orgId }),
      { mode: 0o600 },
    );
  }
  if (pull) {
    backup();
    let preserved = 0;
    for (const scope of targets) {
      const output = path.join(
        root,
        ".ops",
        `vercel-${scope}-${Date.now()}.env`,
      );
      cli([
        "env",
        "pull",
        output,
        "--environment",
        scope,
        "--scope",
        reviewed.orgId,
        "--yes",
      ]);
      fs.chmodSync(output, 0o600);
      const remote = parse(fs.readFileSync(output));
      for (const [name, value] of Object.entries(remote)) {
        if (["[SENSITIVE]", "[ENCRYPTED]"].includes(value)) {
          preserved++;
          continue;
        }
        check(
          !name.startsWith("NEXT_PUBLIC_"),
          "Unexpected public-prefixed configuration in Admin export.",
        );
        data[scope][name] = value;
      }
    }
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", {
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        pulled: targets,
        redactedValuesPreserved: preserved,
        valuesLogged: false,
      }),
    );
    return;
  }
  for (const scope of targets)
    for (const entry of plan(data, scope))
      cli(
        [
          "env",
          "add",
          entry.name,
          scope,
          "--force",
          "--yes",
          "--scope",
          reviewed.orgId,
          ...(entry.type === "secret" ? ["--sensitive"] : []),
        ],
        entry.value,
      );
  console.log(JSON.stringify({ applied: targets, valuesLogged: false }));
}
if (require.main === module)
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(
      e.message || "Environment operation stopped without exposing values.",
    );
    process.exitCode = 1;
  }
module.exports = { plan, main };
