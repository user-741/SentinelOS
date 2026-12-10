import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui/primitives";

export const metadata = { title: "API guide" };

const RESOURCES: { path: string; what: string; filters?: string }[] = [
  { path: "/api/v1/devices", what: "Every PC: status, Windows version, hardware, IP address, agent version, group, employee, security summary and the latest CPU, memory and disk readings." },
  { path: "/api/v1/devices/{id}", what: "One PC in full, including each security check, the agent's health and its open alerts." },
  { path: "/api/v1/alerts", what: "Alerts with their type, severity, status, PC and suggested fix.", filters: "status=open or status=resolved, since=<ISO date>" },
  { path: "/api/v1/tickets", what: "Tickets with status, priority, PC, the employee they're for and who they're assigned to." },
  { path: "/api/v1/changes", what: "What changed on PCs: software, services, startup items, security settings and hardware.", filters: "since=<ISO date>, deviceId=<id>" },
  { path: "/api/v1/updates", what: "Windows updates each PC is missing." },
  { path: "/api/v1/software", what: "Installed software on every PC." },
  { path: "/api/v1/employees", what: "Employees and the PCs assigned to them." },
];

const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{children}</pre>;

export default function ApiHelpPage() {
  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <Link href="/help" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> Help
      </Link>
      <PageHeader title="API guide" description="Read your SentinelOS data from reports, spreadsheets, Power BI and your own scripts." />
      <Card>
        <CardHeader>
          <CardTitle>Getting started</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Create a token in <Link href="/settings#api" className="text-primary underline underline-offset-2">Settings, API access</Link>. Send it in the Authorization header of every request. A token can read what its owner can see. It can&apos;t change anything, run commands or see passwords, because SentinelOS doesn&apos;t keep any.
          </p>
          <Code>{`curl -H "Authorization: Bearer sos_xxxxxxxx_..." https://your-server/api/v1/devices`}</Code>
          <p>PowerShell:</p>
          <Code>{`$h = @{ Authorization = "Bearer sos_xxxxxxxx_..." }
Invoke-RestMethod -Headers $h -Uri "https://your-server/api/v1/alerts?status=open"`}</Code>
          <p>
            In the desktop app, the console only listens on this computer, so call it from here at <code>http://127.0.0.1:47310</code>. Each token can make 600 requests a minute.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Paging</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            Lists return up to <code>limit</code> items (100 by default, 1,000 at most) and a <code>nextCursor</code>. Pass it as <code>cursor</code> to get the next page. When <code>nextCursor</code> is null, you have everything.
          </p>
          <Code>{`{ "data": [ ... ], "nextCursor": "cm4x..." }

GET /api/v1/software?limit=1000&cursor=cm4x...`}</Code>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>What you can read</CardTitle>
        </CardHeader>
        <ul className="divide-y text-sm">
          {RESOURCES.map((r) => (
            <li key={r.path} className="space-y-1 px-4 py-3">
              <code className="font-mono text-xs font-semibold">GET {r.path}</code>
              <p className="text-muted-foreground">{r.what}</p>
              {r.filters && <p className="text-xs text-muted-foreground">Filters: {r.filters}</p>}
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Errors</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          <p>401: the token is missing, wrong, expired or revoked.</p>
          <p>403: the token&apos;s owner isn&apos;t allowed to see that.</p>
          <p>422: a filter or cursor isn&apos;t valid. The message says which.</p>
          <p>429: more than 600 requests in a minute. Wait and try again.</p>
          <p>Every error comes back as <code>{`{ "error": "..." }`}</code>.</p>
        </CardContent>
      </Card>
    </div>
  );
}
