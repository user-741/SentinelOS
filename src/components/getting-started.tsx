"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, Circle, X } from "lucide-react";
import { Card } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

type Step = { done: boolean; title: string; body: string; action?: React.ReactNode };

/** First-run checklist. Hides itself when every step is done, or when dismissed. */
export function GettingStarted({ devices, users, employees, assigned, canEnroll, desktop }: { devices: number; users: number; employees: number; assigned: number; canEnroll: boolean; desktop: boolean }) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem("sentinel.gettingStarted.dismissed") === "1");
    } catch {
      setHidden(false);
    }
  }, []);

  const steps: Step[] = [
    { done: true, title: "Create your administrator account", body: "Done. You're signed in." },
    {
      done: devices > 0,
      title: "Add your first computer",
      body: canEnroll ? "Click Add device, then run the command it gives you on a Windows PC. The PC appears here within a minute." : "Ask an administrator to add your computers.",
    },
    {
      done: employees > 0 && assigned > 0,
      title: "Record who uses each computer",
      body: "Add your staff under Employees, then assign each device to its owner on the device page.",
      action: (
        <Link href="/employees" className="text-xs text-primary hover:underline">
          Go to Employees
        </Link>
      ),
    },
    {
      done: users > 1,
      title: "Invite your team (optional)",
      body: "Give other technicians their own sign-in so every action is recorded under their name.",
      action: (
        <Link href="/settings#users" className="text-xs text-primary hover:underline">
          Add a user
        </Link>
      ),
    },
  ];
  if (desktop)
    steps.push({
      done: false,
      title: "Keep SentinelOS running",
      body: "Computers can only check in while SentinelOS is open. Closing the window keeps it running in the system tray. To start it automatically, right-click the tray icon and tick Start when I sign in.",
    });

  const remaining = steps.filter((s) => !s.done).length;
  if (hidden || (devices > 0 && remaining <= (desktop ? 1 : 0))) return null;

  return (
    <Card className="mb-3 p-5">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">Getting started</h2>
          <p className="text-sm text-muted-foreground">A few steps to get your computers reporting in.</p>
        </div>
        <button
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label="Hide getting started"
          title="Hide"
          onClick={() => {
            try {
              localStorage.setItem("sentinel.gettingStarted.dismissed", "1");
            } catch {}
            setHidden(true);
          }}
        >
          <X className="size-4" />
        </button>
      </div>
      <ol className="space-y-3">
        {steps.map((s) => (
          <li key={s.title} className="flex items-start gap-3">
            {s.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
            <div className="min-w-0 flex-1">
              <div className={cn("text-sm font-medium", s.done && "text-muted-foreground line-through decoration-muted-foreground/40")}>{s.title}</div>
              {!s.done && <p className="mt-0.5 text-sm text-muted-foreground">{s.body}</p>}
            </div>
            {!s.done && s.action && <div className="shrink-0">{s.action}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
