"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const root = path.resolve(__dirname, ".."),
  file = path.join(root, ".env.vercel.json");
function privateJSON(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.mode & 0o077)
    throw Error(
      "Private regular configuration files with mode 0600 are required.",
    );
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
try {
  const config = privateJSON(file),
    backend = path.resolve(
      config.shared.BACKEND_COPY_ROOT || path.join(root, "../BelivrHQ-Backend"),
    ),
    source = privateJSON(path.join(backend, ".env.vercel.json"));
  const changes = {};
  for (const [target, scope] of [
    ["LIVE", "production"],
    ["STAGING", "preview"],
  ]) {
    const values = { ...source.shared, ...source[scope] };
    if (
      values.SUPABASE_URL !==
      `https://${target === "LIVE" ? "wghdeciprsbeinglusbj" : "knmlbctuukwsrxdwndst"}.supabase.co`
    )
      throw Error("Backend Supabase identity mismatch.");
    changes[target + "_SUPABASE_SERVICE_ROLE_KEY"] =
      values.SUPABASE_SERVICE_ROLE_KEY;
  }
  const mail = { ...source.shared, ...source.production };
  changes.RESEND_API_KEY = mail.RESEND_API_KEY;
  changes.RESEND_FROM = mail.RESEND_FROM;
  for (const [name, value] of Object.entries(changes)) {
    if (
      typeof value !== "string" ||
      !value ||
      ["[SENSITIVE]", "[ENCRYPTED]"].includes(value)
    )
      throw Error(
        "Existing private provisioning or email credentials are unavailable.",
      );
    if (config.shared[name] && config.shared[name] !== value)
      throw Error(
        "An existing Admin value differs. Review rotation privately instead of overwriting it.",
      );
  }
  const dir = path.join(root, ".ops/env-backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(
    path.join(dir, "before-provisioning-" + Date.now() + ".json"),
    fs.readFileSync(file),
    { flag: "wx", mode: 0o600 },
  );
  Object.assign(config.shared, changes);
  const temp = file + "." + process.pid + ".tmp";
  try {
    fs.writeFileSync(temp, JSON.stringify(config, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  console.log(
    "Existing pinned backend provisioning and email credentials copied privately. No email was sent and no hosted user or database record was created.",
  );
} catch {
  console.error(
    "Provisioning configuration sync stopped. Check private file permissions, project identities and existing credential availability; values were not logged.",
  );
  process.exitCode = 1;
}
