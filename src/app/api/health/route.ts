import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/** Liveness/readiness probe for Docker and load balancers. Reveals nothing sensitive. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok", database: "up" });
  } catch {
    return NextResponse.json({ status: "degraded", database: "down" }, { status: 503 });
  }
}
