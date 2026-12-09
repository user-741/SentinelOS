import Link from "next/link";
import { redirect } from "next/navigation";
import { Users } from "lucide-react";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getScope } from "@/lib/scope";
import { Badge, Card, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { SimulatedBadge } from "@/components/status";
import { EmployeeActions, NewEmployeeButton } from "./employee-actions";

export const metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ q?: string; inactive?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const showInactive = sp.inactive === "1";
  const scope = await getScope();
  const employees = await prisma.employee.findMany({
    where: {
      isSimulated: scope === "simulated",
      ...(showInactive ? {} : { isActive: true }),
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { department: { contains: q, mode: "insensitive" } }] } : {}),
    },
    orderBy: { name: "asc" },
    include: { devices: { select: { id: true, hostname: true } } },
  });
  const manage = can(user.role, "employees:manage");

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader title="Employees" description="People who are assigned managed devices." actions={manage && scope === "production" ? <NewEmployeeButton /> : null} />
      <form className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name, email or department"
          className="h-9 w-72 rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <label className="flex items-center gap-2 text-muted-foreground">
          <input type="checkbox" name="inactive" value="1" defaultChecked={showInactive} className="accent-[hsl(var(--primary))]" /> Include inactive
        </label>
        <button className="h-9 rounded-md border px-3 hover:bg-accent">Apply</button>
      </form>
      <Card>
        {employees.length === 0 ? (
          <EmptyState icon={<Users />} title="No employees found">
            {manage && scope === "production" ? "Add employees so devices can be assigned to them." : null}
          </EmptyState>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Email</Th>
                <Th>Department</Th>
                <Th>Job title</Th>
                <Th>Assigned devices</Th>
                <Th>Status</Th>
                {manage && <Th className="text-right">Actions</Th>}
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => (
                <tr key={e.id} className="hover:bg-accent/40">
                  <Td className="font-medium">
                    {e.name} {e.isSimulated && <SimulatedBadge />}
                  </Td>
                  <Td className="text-muted-foreground">{e.email}</Td>
                  <Td>{e.department}</Td>
                  <Td className="text-muted-foreground">{e.jobTitle}</Td>
                  <Td>
                    {e.devices.length === 0 ? (
                      <span className="text-muted-foreground">None</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {e.devices.map((d) => (
                          <Link key={d.id} href={`/devices/${d.id}`}>
                            <Badge tone="info" className="hover:bg-primary/20">
                              {d.hostname}
                            </Badge>
                          </Link>
                        ))}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={e.isActive ? "ok" : "neutral"}>{e.isActive ? "active" : "inactive"}</Badge>
                  </Td>
                  {manage && (
                    <Td className="text-right">
                      <EmployeeActions employee={{ id: e.id, name: e.name, email: e.email, department: e.department, jobTitle: e.jobTitle, isActive: e.isActive }} />
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
