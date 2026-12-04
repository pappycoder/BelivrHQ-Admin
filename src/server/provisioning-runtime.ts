import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { createClient } from "@supabase/supabase-js";
import engine from "../../vendor/application-provisioning.cjs";
import type { ProvisioningRuntime } from "./application-provisioner";
/** All runtime dependencies ship inside this project; no sibling checkout on Vercel. */
export function loadProvisioningRuntime(): ProvisioningRuntime {
  return {
    engine,
    PrismaClient,
    PrismaPg,
    createClient,
  } as unknown as ProvisioningRuntime;
}
