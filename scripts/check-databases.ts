import { loadConfig } from "../src/server/config";
import { DatabaseService } from "../src/server/database";
async function main() {
  const config = loadConfig(),
    db = new DatabaseService(config);
  try {
    for (const target of config.allowedTargets) {
      try {
        const result = await db.overview(target);
        const table = result.tables.find((t) => t.schema === "public");
        if (table) await db.analytics(target, table.id);
        console.log(
          JSON.stringify({
            environment: target,
            project: result.project,
            tlsVerified: true,
            readOnly: true,
            tableCount: result.tableCount,
            overview: true,
            tableAnalytics: !!table,
          }),
        );
      } catch {
        console.error(
          JSON.stringify({
            environment: target,
            ready: false,
            message:
              "Read-only connectivity check failed; check the private URL, trusted CA, provider availability and statistics permissions. No provider details logged.",
          }),
        );
        process.exitCode = 1;
      }
    }
  } finally {
    await db.close();
  }
}
main().catch(() => {
  console.error(
    "Local configuration unavailable. No database mutation was attempted.",
  );
  process.exitCode = 1;
});
