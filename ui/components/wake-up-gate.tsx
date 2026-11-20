"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { health } from "@/lib/api";

const POLL_MS = 2_000;
const GIVE_UP_MS = 90_000;
const EXPECTED_MS = 40_000;
/** Don't flash the overlay if the API answers quickly. */
const SHOW_AFTER_MS = 1_200;

type State = "checking" | "waking" | "ready" | "gave_up";

/**
 * Polls GET /api/health on load. Until the API answers, shows the "waking up the demo server" screen
 * (Stitch login.html "State B"); children render only once the API is reachable.
 */
export function WakeUpGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  const runRef = useRef(0);

  const start = useCallback(() => {
    const run = ++runRef.current;
    startRef.current = Date.now();
    setElapsed(0);
    setState("checking");

    const attempt = async () => {
      if (run !== runRef.current) return;
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), POLL_MS * 2);
      try {
        await health(ctrl.signal);
        if (run === runRef.current) setState("ready");
        return;
      } catch {
        /* still asleep */
      } finally {
        clearTimeout(timeout);
      }
      if (run !== runRef.current) return;
      const spent = Date.now() - startRef.current;
      if (spent >= GIVE_UP_MS) {
        setState("gave_up");
        return;
      }
      setTimeout(attempt, POLL_MS);
    };
    void attempt();
  }, []);

  useEffect(() => {
    start();
    // runRef is a run counter, not a DOM ref: bumping it cancels the pending poll loop.
    const runs = runRef;
    return () => {
      runs.current++;
    };
  }, [start]);

  useEffect(() => {
    if (state === "ready") return;
    const id = setInterval(() => {
      const e = Date.now() - startRef.current;
      setElapsed(e);
      setState((s) => (s === "checking" && e >= SHOW_AFTER_MS ? "waking" : s));
    }, 250);
    return () => clearInterval(id);
  }, [state]);

  if (state === "ready") return <>{children}</>;
  if (state === "checking") {
    return <div className="min-h-screen bg-surface" aria-busy="true" />;
  }

  const seconds = Math.floor(elapsed / 1000);
  const pct = Math.min(95, (elapsed / EXPECTED_MS) * 100);
  const overdue = elapsed > EXPECTED_MS;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/95 p-space-lg"
      role="status"
      aria-live="polite"
      data-testid="wake-up-overlay"
    >
      <section className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-6 text-white shadow-xl sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(#38bdf8_1px,transparent_1px)] opacity-10 [background-size:16px_16px]" />
        <div className="relative">
          <div className="mb-5 flex justify-center">
            <div className="relative flex items-center justify-center">
              {state === "waking" && (
                <>
                  <div className="absolute h-20 w-20 animate-ping rounded-full bg-blue-500/20" />
                  <div className="absolute h-16 w-16 animate-pulse rounded-full bg-blue-500/30" />
                </>
              )}
              <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-blue-400/30 bg-gradient-to-tr from-blue-600 to-indigo-600 shadow-lg">
                <Icon
                  name={state === "gave_up" ? "cloud_off" : "cloud_sync"}
                  className="text-3xl"
                />
              </div>
            </div>
          </div>

          {state === "waking" ? (
            <>
              <div className="mb-6 text-center">
                <h2 className="mb-2 text-xl font-bold tracking-tight sm:text-2xl">
                  Waking up the demo server (~40 s)…
                </h2>
                <p className="mx-auto max-w-sm text-sm leading-relaxed text-slate-300">
                  The free demo server goes to sleep when nobody is using it. The first request
                  starts it again, which usually takes about 40 seconds. This page continues by
                  itself once the server answers.
                </p>
              </div>
              <div className="rounded-xl border border-slate-700/80 bg-slate-800/80 p-4">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-slate-200">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-blue-400" />
                    Waiting for the server to respond
                  </span>
                  <span
                    className="font-mono font-semibold text-blue-300"
                    data-testid="wake-elapsed"
                  >
                    {seconds}s
                  </span>
                </div>
                <div
                  className="relative h-2.5 w-full overflow-hidden rounded-full border border-slate-700/50 bg-slate-900 p-0.5"
                  role="progressbar"
                  aria-label="Elapsed time"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(GIVE_UP_MS / 1000)}
                  aria-valuenow={seconds}
                >
                  {overdue ? (
                    <div className="h-full w-2/5 animate-indeterminate rounded-full bg-gradient-to-r from-blue-600 via-blue-400 to-indigo-400" />
                  ) : (
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-blue-600 via-blue-400 to-indigo-400 transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  )}
                </div>
                <p className="mt-2.5 border-t border-slate-700/40 pt-2 text-[11px] text-slate-400">
                  {overdue
                    ? "Taking a little longer than usual. Still trying every 2 seconds…"
                    : "Checking every 2 seconds."}
                </p>
              </div>
            </>
          ) : (
            <div className="text-center">
              <h2 className="mb-2 text-xl font-bold tracking-tight sm:text-2xl">
                The server is not responding
              </h2>
              <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-slate-300">
                We waited 90 seconds without an answer. The demo server may be restarting or down.
                Try again in a minute.
              </p>
              <Button onClick={start} data-testid="wake-retry">
                <Icon name="refresh" className="text-base" />
                Try again
              </Button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
