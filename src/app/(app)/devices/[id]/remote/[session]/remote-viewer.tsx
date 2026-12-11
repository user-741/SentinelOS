"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";

type State = "connecting" | "waiting" | "live" | "ended";
const MODIFIERS = [16, 17, 18, 91, 92];

/** Shows the PC's screen and sends the technician's mouse and keyboard to it. */
export function RemoteViewer({ deviceId, hostname, session }: { deviceId: string; hostname: string; session: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const socket = useRef<WebSocket | null>(null);
  const [state, setState] = useState<State>("connecting");
  const [message, setMessage] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [frames, setFrames] = useState(0);
  const lastMove = useRef(0);

  useEffect(() => {
    let url: string | null = null;
    try {
      url = sessionStorage.getItem(`sentinel.remote.${session}`);
    } catch {
      url = null;
    }
    if (!url) {
      setState("ended");
      setMessage("This session can't be opened again. Start a new one from Remote access.");
      return;
    }
    const ws = new WebSocket(url);
    ws.binaryType = "blob";
    socket.current = ws;
    let live = false;
    const slow = setTimeout(() => {
      if (!live) setMessage("The PC hasn't joined yet. It picks up the request at its next check-in, usually within a minute.");
    }, 20_000);
    ws.onopen = () => {
      try {
        sessionStorage.removeItem(`sentinel.remote.${session}`);
      } catch {
        /* ignore */
      }
    };
    ws.onmessage = async (ev) => {
      if (typeof ev.data === "string") {
        let m: { t?: string; state?: string; user?: string; m?: string };
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (m.t === "relay") setState(m.state === "connected" ? "live" : "waiting");
        if (m.t === "hello") {
          live = true;
          setState("live");
          setMessage(null);
          setWho(typeof m.user === "string" ? m.user.slice(0, 60) : null);
        }
        if (m.t === "note" && typeof m.m === "string") setNote(m.m.slice(0, 200));
        return;
      }
      try {
        const bmp = await createImageBitmap(ev.data as Blob);
        const c = canvas.current;
        if (c) {
          if (c.width !== bmp.width || c.height !== bmp.height) {
            c.width = bmp.width;
            c.height = bmp.height;
          }
          c.getContext("2d")?.drawImage(bmp, 0, 0);
        }
        bmp.close();
        setNote(null);
        setFrames((n) => n + 1);
      } finally {
        if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ack"}');
      }
    };
    ws.onclose = (ev) => {
      setState("ended");
      setMessage(ev.reason || (live ? "The session ended." : "Couldn't reach the PC. Check it's online and try again."));
    };
    return () => {
      clearTimeout(slow);
      ws.close(1000, "The technician ended the session");
    };
  }, [session]);

  const send = (msg: Record<string, unknown>) => {
    const ws = socket.current;
    if (ws && ws.readyState === WebSocket.OPEN && state === "live") ws.send(JSON.stringify(msg));
  };
  const point = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  // The wheel needs a listener that can stop the page scrolling.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY) send({ t: "w", d: -Math.sign(e.deltaY) * 120 });
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  });

  const status =
    state === "connecting" ? "Connecting…" : state === "waiting" ? "Waiting for the PC to join…" : state === "live" ? `Connected${who ? ` to ${who}'s screen` : ""}` : "Session ended";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/devices/${deviceId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {hostname}
        </Link>
        <h1 className="text-lg font-semibold">Remote control</h1>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground" role="status">
          {(state === "connecting" || state === "waiting") && <Loader2 className="size-4 animate-spin" />}
          {status}
        </span>
        {state !== "ended" && (
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => socket.current?.close(1000, "The technician ended the session")}>
            End session
          </Button>
        )}
      </div>
      {message && <p className="text-sm text-muted-foreground">{message}</p>}
      {note && <p className="text-sm text-warn">{note}</p>}
      <div className="rounded-md border bg-black/90 p-1">
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={`Screen of ${hostname}. Click to control it; keys you press go to the PC.`}
          className="mx-auto block h-auto max-h-[calc(100vh-11rem)] w-auto max-w-full cursor-default outline-none focus-visible:ring-2 focus-visible:ring-signal"
          width={1280}
          height={720}
          onMouseMove={(e) => {
            const now = performance.now();
            if (now - lastMove.current < 30) return;
            lastMove.current = now;
            send({ t: "m", ...point(e) });
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            canvas.current?.focus();
            send({ t: "b", b: e.button, d: true, ...point(e) });
          }}
          onMouseUp={(e) => {
            e.preventDefault();
            send({ t: "b", b: e.button, d: false, ...point(e) });
          }}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            e.preventDefault();
            send({ t: "k", k: e.keyCode, d: true });
          }}
          onKeyUp={(e) => {
            e.preventDefault();
            send({ t: "k", k: e.keyCode, d: false });
          }}
          onBlur={() => MODIFIERS.forEach((k) => send({ t: "k", k, d: false }))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {state === "live"
          ? `Click the screen to control it. The person at the PC sees a banner with your name and can stop sharing at any time. ${frames ? "" : "Waiting for the first picture…"}`
          : "The person at the PC sees a banner with your name and can stop sharing at any time. Sessions end after an hour."}
      </p>
    </div>
  );
}
