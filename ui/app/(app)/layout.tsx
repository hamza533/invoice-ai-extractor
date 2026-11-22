"use client";

import { AppShell } from "@/components/app-shell";
import { SessionProvider } from "@/components/session";
import { Skeleton } from "@/components/ui/skeleton";

function ShellSkeleton() {
  return (
    <div className="min-h-screen bg-surface" aria-busy="true">
      <div className="fixed left-0 top-0 hidden h-screen w-64 border-r border-outline-variant bg-surface-container-lowest lg:block" />
      <div className="fixed left-0 right-0 top-0 h-16 border-b border-outline-variant bg-surface-container-lowest lg:left-64" />
      <div className="flex flex-col gap-space-lg p-space-lg pt-20 lg:pl-[17.5rem]">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

export default function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider fallback={<ShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
