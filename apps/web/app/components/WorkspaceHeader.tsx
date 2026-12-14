"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Brand } from "./Brand";
import { SessionAccountNav } from "./SessionAccountNav";
import { WorkspaceVendorSearch } from "./WorkspaceVendorSearch";
import type { ActivityCounts } from "@/lib/workspace-activity";

type WorkspaceRole = "couple" | "vendor" | "admin";
type Destination = { key: string; label: string; href: string };

const vendorLinks: Destination[] = [
  { key: "overview", label: "Overview", href: "/dashboard" },
  { key: "enquiries", label: "Enquiries", href: "/dashboard/enquiries" },
  { key: "quotes", label: "Quotes", href: "/dashboard/quotes" },
  { key: "bookings", label: "Bookings", href: "/dashboard/bookings" },
  { key: "payments", label: "Payments", href: "/dashboard/payments" },
  { key: "messages", label: "Messages", href: "/dashboard/messages" },
];
const vendorMore: Destination[] = [
  { key: "profile", label: "Business profile", href: "/dashboard/profile" },
  { key: "packages", label: "Packages", href: "/dashboard/profile#packages" },
  { key: "payouts", label: "Payout account", href: "/dashboard/payouts" },
  {
    key: "portfolio",
    label: "Portfolio",
    href: "/dashboard/profile#portfolio",
  },
  { key: "reviews", label: "Reviews", href: "/dashboard/reviews" },
  { key: "insights", label: "Insights", href: "/dashboard?view=insights" },
  { key: "settings", label: "Settings", href: "/dashboard?view=settings" },
];
const coupleLinks: Destination[] = [
  { key: "overview", label: "Overview", href: "/couples/dashboard" },
  { key: "vendors", label: "Find vendors", href: "/couples/vendors" },
  { key: "matches", label: "Matches", href: "/couples/match" },
  {
    key: "saved",
    label: "Saved vendors",
    href: "/couples/dashboard?view=saved#couple-shortlist",
  },
  { key: "quotes", label: "Quotes", href: "/couples/quotes" },
  { key: "bookings", label: "Bookings", href: "/couples/bookings" },
  { key: "payments", label: "Payments", href: "/couples/payments" },
  { key: "messages", label: "Messages", href: "/couples/messages" },
];
const coupleMore: Destination[] = [
  {
    key: "details",
    label: "Wedding details",
    href: "/couples/planning#details",
  },
  { key: "budget", label: "Budget", href: "/couples/planning#budget" },
  {
    key: "planning",
    label: "Planning",
    href: "/couples/planning#checklist",
  },
  {
    key: "settings",
    label: "Account settings",
    href: "/couples/dashboard?view=settings",
  },
];
const adminLinks: Destination[] = [
  { key: "overview", label: "Overview", href: "/admin" },
  { key: "users", label: "Users", href: "/admin/users" },
  { key: "transactions", label: "Transactions", href: "/admin/transactions" },
  { key: "finance", label: "Finance controls", href: "/admin/payments" },
  { key: "marketplace", label: "Marketplace", href: "/admin/marketplace" },
  { key: "activity", label: "Activity log", href: "/admin/activity" },
];

export function WorkspaceNavigation({
  role,
  activeSection,
}: {
  role: WorkspaceRole;
  activeSection?: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<ActivityCounts>({
    quotes: 0,
    bookings: 0,
    payments: 0,
    messages: 0,
  });
  useEffect(() => {
    if (role !== "couple") return;
    const controller = new AbortController();
    let sequence = 0;
    const refresh = async () => {
      if (document.visibilityState === "hidden") return;
      const current = ++sequence;
      try {
        const response = await fetch("/api/workspace/activity", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) {
          if (current === sequence)
            setCounts({ quotes: 0, bookings: 0, payments: 0, messages: 0 });
          return;
        }
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && current === sequence && data.counts)
          setCounts(data.counts);
      } catch {}
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    const update = () => void refresh();
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("smitten:activity-changed", update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("smitten:activity-changed", update);
    };
  }, [role, pathname]);
  const totalUnread =
    role === "couple"
      ? Object.values(counts).reduce((sum, n) => sum + n, 0)
      : 0;

  const links =
    role === "vendor"
      ? vendorLinks
      : role === "couple"
        ? coupleLinks
        : adminLinks;
  const more =
    role === "vendor" ? vendorMore : role === "couple" ? coupleMore : [];
  const activeKey =
    activeSection ??
    (pathname.startsWith("/bookings/")
      ? "bookings"
      : pathname.startsWith("/quotes/")
        ? "quotes"
        : pathname.startsWith("/messages/")
          ? "messages"
          : [...links, ...more].find(
              (item) => !/[?#]/.test(item.href) && item.href === pathname,
            )?.key);
  const renderLink = (item: Destination) => (
    <Link
      key={item.key}
      href={item.href}
      aria-current={activeKey === item.key ? "page" : undefined}
      aria-label={
        role === "couple" && counts[item.key as keyof ActivityCounts] > 0
          ? `${item.label}, ${counts[item.key as keyof ActivityCounts]} unread`
          : undefined
      }
      onClick={(event) => {
        setOpen(false);
        const menu = event.currentTarget.closest("details");
        if (menu) menu.open = false;
      }}
    >
      {item.label}
      {role === "couple" && counts[item.key as keyof ActivityCounts] > 0 && (
        <span className="workspace-unread-badge" aria-hidden="true">
          {counts[item.key as keyof ActivityCounts] > 99
            ? "99+"
            : counts[item.key as keyof ActivityCounts]}
        </span>
      )}
    </Link>
  );

  return (
    <nav
      className={`workspace-navigation${open ? " is-open" : ""}`}
      aria-label={
        role === "vendor"
          ? "Vendor workspace"
          : role === "couple"
            ? "Wedding workspace"
            : "Admin workspace"
      }
    >
      <button
        className="workspace-navigation-toggle"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X size={18} /> : <Menu size={18} />} Workspace menu{" "}
        {totalUnread > 0 && (
          <span
            className="workspace-unread-badge"
            aria-label={`${totalUnread} unread updates`}
          >
            {totalUnread > 99 ? "99+" : totalUnread}
          </span>
        )}
        <ChevronDown size={16} />
      </button>
      <div className="workspace-navigation-links">
        {links.map(renderLink)}
        {more.length > 0 && (
          <details className="workspace-navigation-more">
            <summary>
              More <ChevronDown size={15} />
            </summary>
            <div>{more.map(renderLink)}</div>
          </details>
        )}
        <div className="workspace-navigation-mobile-more">
          {more.map(renderLink)}
        </div>
      </div>
    </nav>
  );
}

export function WorkspaceHeader({
  role,
  activeSection,
  accountControls,
  search,
  className = "",
}: {
  role: WorkspaceRole;
  activeSection?: string;
  accountControls?: ReactNode;
  search?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`workspace-topbar ${className}`}>
      <div className="workspace-topbar-row">
        <Brand />
        <div className="workspace-topbar-middle">
          {search ??
            (role === "couple" ? (
              <WorkspaceVendorSearch />
            ) : (
              <span className="workspace-topbar-label">
                {role === "vendor" ? "Vendor workspace" : "Admin workspace"}
              </span>
            ))}
        </div>
        <div className="workspace-topbar-account">
          {accountControls ?? <SessionAccountNav variant="compact" />}
        </div>
      </div>
      <WorkspaceNavigation role={role} activeSection={activeSection} />
    </header>
  );
}
