import { defineConfig } from "prisma/config";
// Generation only. Admin deliberately has no migration command or migration files.
export default defineConfig({
  schema: "../prisma/schema.prisma",
  datasource: {
    url:
      process.env.DATABASE_URL ||
      "postgresql://postgres:generate-only@127.0.0.1:1/generate_only",
  },
});
