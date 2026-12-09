"use client";

import { AlertTriangle } from "lucide-react";
import { Button, Card } from "@/components/ui/primitives";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg p-6 text-center">
      <AlertTriangle className="mx-auto size-6 text-crit" />
      <h2 className="mt-3 font-semibold">Something went wrong loading this page</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        The error has been logged{error.digest ? ` (reference ${error.digest})` : ""}. Check that the database is reachable, then try again.
      </p>
      <Button className="mt-4" onClick={reset}>
        Try again
      </Button>
    </Card>
  );
}
