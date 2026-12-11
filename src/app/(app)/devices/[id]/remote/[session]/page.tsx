import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { idSchema } from "@/lib/validation";
import { RemoteViewer } from "./remote-viewer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Remote control" };

export default async function RemoteControlPage({ params }: { params: Promise<{ id: string; session: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "remote:connect")) notFound();
  const { id: rawId, session } = await params;
  const id = idSchema.safeParse(rawId);
  if (!id.success || !/^[0-9a-f-]{36}$/.test(session)) notFound();
  const device = await prisma.device.findUnique({ where: { id: id.data }, select: { hostname: true } });
  if (!device) notFound();
  return <RemoteViewer deviceId={id.data} hostname={device.hostname} session={session} />;
}
