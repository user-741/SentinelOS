import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { PortalSignOut } from "../portal-client";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/portal/login");
  if (user.role !== "STAFF") redirect("/");
  return (
    <>
      <div className="mb-5 flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">Signed in as {user.name}</span>
        <PortalSignOut />
      </div>
      {children}
    </>
  );
}
