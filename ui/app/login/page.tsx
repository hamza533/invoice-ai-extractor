"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Icon } from "@/components/icon";
import { Button } from "@/components/ui/button";
import { ApiError, auth, errorMessage, setCsrfToken } from "@/lib/api";
import type { AuthConfig } from "@/lib/types";

/** Only allow same-origin relative paths as the post-login destination. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) {
    return "/";
  }
  return value;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    auth
      .config()
      .then(setConfig)
      .catch(() => setConfig({ demo_mode: false, demo_credentials: null }));
    // Already signed in? Skip the form.
    auth
      .me()
      .then(() => router.replace(next))
      .catch(() => undefined);
  }, [router, next]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await auth.login(email.trim(), password);
      setCsrfToken(res.csrf_token);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Incorrect email or password.");
      } else if (err instanceof ApiError && err.status === 429) {
        setError("Too many attempts. For your security, please wait 15 minutes and try again.");
      } else {
        setError(errorMessage(err));
      }
      setSubmitting(false);
    }
  }

  const demo = config?.demo_credentials ?? null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-100 p-space-lg sm:p-space-xl">
      <section className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-7 text-center">
          <div className="mb-3 inline-flex justify-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary-container text-white shadow-md">
              <Icon name="receipt_long" className="text-3xl" />
            </span>
          </div>
          <div className="mb-1 flex items-center justify-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">InvoiceAI</h1>
            {config?.demo_mode && (
              <span className="rounded-full border border-secondary-fixed-dim bg-secondary-fixed px-2 py-0.5 text-label-caps text-on-secondary-fixed">
                DEMO MODE
              </span>
            )}
          </div>
          <p className="mx-auto mt-1 max-w-xs text-sm text-slate-500">
            Sign in to check your invoices and send them where they need to go.
          </p>
        </div>

        <form className="space-y-4" onSubmit={onSubmit} noValidate={false}>
          <div>
            <label
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
              htmlFor="email"
            >
              Email
            </label>
            <div className="relative rounded-lg shadow-sm">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <Icon name="person" className="text-lg" />
              </span>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="block w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-primary-container focus:ring-2 focus:ring-primary-container/40"
                data-testid="login-email"
              />
            </div>
          </div>
          <div>
            <label
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700"
              htmlFor="password"
            >
              Password
            </label>
            <div className="relative rounded-lg shadow-sm">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <Icon name="lock" className="text-lg" />
              </span>
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 py-2.5 pl-10 pr-10 font-mono text-sm tracking-wider text-slate-900 outline-none transition focus:border-primary-container focus:ring-2 focus:ring-primary-container/40"
                data-testid="login-password"
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((s) => !s)}
              >
                <Icon name={showPassword ? "visibility_off" : "visibility"} className="text-lg" />
              </button>
            </div>
          </div>

          {error && (
            <p
              className="rounded-lg border-l-4 border-error bg-rose-50 px-3 py-2 text-body-sm text-on-error-container"
              role="alert"
              data-testid="login-error"
            >
              {error}
            </p>
          )}

          <Button
            type="submit"
            size="lg"
            className="group mt-2 w-full"
            disabled={submitting}
            data-testid="login-submit"
          >
            <span>{submitting ? "Signing in…" : "Sign in"}</span>
            {!submitting && (
              <span className="transition-transform duration-150 group-hover:translate-x-1">→</span>
            )}
          </Button>
        </form>

        {demo && (
          <div
            className="mt-6 rounded-xl border border-blue-200/80 bg-blue-50/70 p-3.5 text-xs"
            data-testid="demo-credentials"
          >
            <div className="flex items-start gap-2.5">
              <Icon name="lightbulb" className="text-base text-amber-500" />
              <div className="w-full">
                <p className="mb-1 font-semibold text-blue-900">Demo credentials</p>
                <div className="mb-2.5 grid grid-cols-1 gap-1.5 font-mono text-[11px] text-blue-800 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-2 rounded border border-blue-100 bg-white/80 px-2 py-1">
                    <span>Email:</span>
                    <strong className="select-all truncate text-slate-900">{demo.email}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded border border-blue-100 bg-white/80 px-2 py-1">
                    <span>Password:</span>
                    <strong className="select-all truncate text-slate-900">{demo.password}</strong>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-blue-100 pt-1">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                    onClick={() => {
                      setEmail(demo.email);
                      setPassword(demo.password);
                    }}
                    data-testid="autofill-demo"
                  >
                    Autofill demo credentials
                  </button>
                  <span className="text-[10px] text-blue-600">
                    Shared demo account: anyone can see what you upload, so please use sample
                    invoices only.
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-100" />}>
      <LoginForm />
    </Suspense>
  );
}
