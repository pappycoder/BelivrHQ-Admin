import { NextResponse } from "next/server";
import { getServices } from "../../../../server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const { config, store } = getServices();
    const state = await store.read();
    if (!state.accounts.some((a) => a.role === "owner" && !a.disabled))
      throw new Error();
    return NextResponse.json(
      {
        success: true,
        data: {
          status: "healthy",
          service: "admin",
          siteOrigin: config.origin,
          durableState: config.storeURL ? "postgres" : "encrypted-local",
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { success: false, data: { status: "unavailable", service: "admin" } },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
