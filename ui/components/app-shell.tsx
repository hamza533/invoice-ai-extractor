"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { Icon } from "@/components/icon";
import { useSession } from "@/components/session";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const NAV = [
  {
    href: "/",
    label: "Documents",
    icon: "description",
    match: (p: string) => p === "/" || p.startsWith("/documents"),
  },
  {
    href: "/upload",
    label: "Upload",
    icon: "cloud_upload",
    match: (p: string) => p.startsWith("/upload"),
  },
  {
    href: "/exports",
    label: "Exports",
    icon: "file_download",
    match: (p: string) => p.startsWith("/exports"),
  },
  {
    href: "/settings",
    label: "Settings",
    icon: "tune",
    match: (p: string) => p.startsWith("/settings"),
  },
];

function Logo() {
  return (
    <span className="flex items-center gap-space-sm">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-container text-white shadow-sm">
        <Icon name="receipt_long" className="text-xl" />
      </span>
      <span className="text-headline-md tracking-tight text-on-surface">InvoiceAI</span>
    </span>
  );
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-space-2xs" aria-label="Main">
      {NAV.map((item) => {
        const active = item.match(pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            data-testid={`nav-${item.label.toLowerCase()}`}
            className={cn(
              "flex items-center gap-space-md rounded-lg px-space-md py-space-sm text-body-base transition-colors",
              active
                ? "bg-primary-container font-semibold text-on-primary-container"
                : "text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface",
            )}
          >
            <Icon name={item.icon} className="text-xl" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, demoMode, logout } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="min-h-screen bg-surface">
      {/* Desktop sidebar (≥1024 px) */}
      <aside className="fixed left-0 top-0 z-50 hidden h-screen w-64 flex-col border-r border-outline-variant bg-surface-container-lowest lg:flex">
        <div className="flex h-16 items-center border-b border-outline-variant px-space-xl">
          <Link href="/" aria-label="InvoiceAI home">
            <Logo />
          </Link>
        </div>
        <div className="px-space-md pt-space-lg">
          <span className="px-space-sm text-label-caps uppercase tracking-wider text-on-surface-variant">
            Workspace
          </span>
        </div>
        <div className="px-space-md pt-space-xs">
          <NavLinks pathname={pathname} />
        </div>
      </aside>

      {/* Top bar */}
      <header className="fixed left-0 right-0 top-0 z-40 flex h-16 items-center justify-between gap-space-md border-b border-outline-variant bg-surface-container-lowest/90 px-space-lg backdrop-blur-xl lg:left-64 lg:px-space-xl">
        <div className="flex items-center gap-space-md">
          <button
            type="button"
            className="rounded-lg p-space-xs text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface lg:hidden"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Icon name={menuOpen ? "close" : "menu"} className="text-2xl" />
          </button>
          <Link href="/" className="lg:hidden" aria-label="InvoiceAI home">
            <Logo />
          </Link>
          {demoMode && (
            <span
              className="hidden items-center gap-space-2xs rounded-full border border-secondary-fixed-dim bg-secondary-fixed px-space-sm py-0.5 text-label-caps text-on-secondary-fixed sm:inline-flex"
              data-testid="demo-pill"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              DEMO MODE
            </span>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex items-center gap-space-md rounded-lg px-space-sm py-space-xs text-left outline-none hover:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-primary-container"
            data-testid="user-menu"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-container-high text-body-sm font-semibold uppercase text-primary">
              {user.email.slice(0, 1)}
            </span>
            <span className="hidden flex-col sm:flex">
              <span className="text-body-sm font-semibold leading-tight text-on-surface">
                {user.email}
              </span>
              <span className="text-label-caps uppercase tracking-wider text-on-surface-variant">
                {user.role}
              </span>
            </span>
            <Icon name="expand_more" className="text-base text-on-surface-variant" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <span className="block truncate text-body-sm font-semibold">{user.email}</span>
              <span className="text-label-caps uppercase text-on-surface-variant">{user.role}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void logout()} data-testid="sign-out">
              <Icon name="logout" className="text-base" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {/* Mobile / tablet menu (<1024 px) */}
      {menuOpen && (
        <div
          id="mobile-nav"
          className="fixed left-0 right-0 top-16 z-40 border-b border-outline-variant bg-surface-container-lowest p-space-md shadow-md lg:hidden"
        >
          {demoMode && (
            <span className="mb-space-sm inline-flex items-center gap-space-2xs rounded-full border border-secondary-fixed-dim bg-secondary-fixed px-space-sm py-0.5 text-label-caps text-on-secondary-fixed sm:hidden">
              <span className="h-1.5 w-1.5 rounded-full bg-secondary" />
              DEMO MODE
            </span>
          )}
          <NavLinks pathname={pathname} onNavigate={() => setMenuOpen(false)} />
        </div>
      )}

      <main className="min-h-screen pt-16 lg:pl-64">{children}</main>
    </div>
  );
}

/** Standard page padding: 16 px gutters on mobile, 24 px on desktop. */
export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-space-xl p-space-lg lg:p-space-xl", className)}>
      {children}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-space-md sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-headline-xl-mobile text-on-surface sm:text-headline-xl">{title}</h1>
        {description && (
          <p className="mt-space-xs text-body-base text-on-surface-variant">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-space-sm">{actions}</div>}
    </div>
  );
}
