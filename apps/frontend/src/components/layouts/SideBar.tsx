"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  Bell,
  BellRing,
  Building2,
  Heart,
  Home,
  LayoutDashboard,
  PlusCircle,
  Scale,
  Shield,
  ShieldAlert,
  Users,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";

interface SideBarProps {
  className?: string;
  notificationCount?: number;
  isOpen?: boolean;
  onClose?: () => void;
  variant?: "drawer" | "permanent";
}

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Match the route exactly, or any sub-route underneath it. */
  match?: "exact" | "prefix";
  badge?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Escrows", href: "/dashboard/escrow", icon: Shield, match: "prefix" },
  {
    label: "Escrow Dashboard",
    href: "/dashboard/escrow-dashboard",
    icon: Shield,
    match: "exact",
  },
  {
    label: "Suggestions view",
    href: "/guest/suggestions",
    icon: LayoutDashboard,
    match: "exact",
  },
  { label: "Rent", href: "/rent", icon: Building2, match: "exact" },
  {
    label: "Events",
    href: "/dashboard/events",
    icon: Building2,
    match: "prefix",
  },
  {
    label: "New Event",
    href: "/dashboard/events/new",
    icon: PlusCircle,
    match: "exact",
  },
  {
    label: "Notifications",
    href: "/dashboard/notifications",
    icon: Bell,
    match: "prefix",
    badge: true,
  },
  {
    label: "Disputes",
    href: "/dashboard/disputes",
    icon: Scale,
    match: "prefix",
  },
  {
    label: "Saved",
    href: "/dashboard/favorites",
    icon: Heart,
    match: "prefix",
  },
  {
    label: "Saved searches",
    href: "/dashboard/saved-searches",
    icon: BellRing,
    match: "exact",
  },
  {
    label: "Earnings",
    href: "/dashboard/earnings",
    icon: Wallet,
    match: "exact",
  },
  { label: "Users", href: "/dashboard/users", icon: Users, match: "prefix" },
  {
    label: "Moderation",
    href: "/dashboard/admin/moderation",
    icon: ShieldAlert,
    match: "prefix",
  },
  {
    label: "My Listings",
    href: "/dashboard/listings",
    icon: Home,
    match: "prefix",
  },
];

/** Exact child routes that must not be reported as active for their parent. */
const OVERRIDDEN_ROUTES = ["/dashboard/events/new"];

function isActiveRoute(
  pathname: string | null,
  item: NavItem
): boolean {
  if (!pathname) return false;
  if (item.match === "exact") return pathname === item.href;

  // "New Event" wins over the broader "Events" entry when present.
  if (
    pathname.startsWith(item.href) &&
    OVERRIDDEN_ROUTES.some((route) => pathname.startsWith(route))
  ) {
    return false;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function SideBar({
  className,
  notificationCount = 0,
  isOpen,
  onClose,
  variant = "permanent",
}: SideBarProps) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement | null>(null);
  const previouslyFocused = useRef<Element | null>(null);

  // Focus management for the mobile drawer: move focus into the drawer when
  // it opens and restore it to the element that opened it when it closes.
  useEffect(() => {
    if (variant !== "drawer") return;

    if (isOpen) {
      previouslyFocused.current =
        typeof document !== "undefined" ? document.activeElement : null;
      const firstLink = navRef.current?.querySelector<HTMLElement>("a");
      firstLink?.focus();
      return;
    }

    const toRestore = previouslyFocused.current as HTMLElement | null;
    if (toRestore && typeof toRestore.focus === "function") {
      toRestore.focus();
    }
    previouslyFocused.current = null;
  }, [isOpen, variant]);

  return (
    <nav
      ref={navRef}
      aria-label="Dashboard navigation"
      id={variant === "drawer" ? "mobile-dashboard-navigation" : undefined}
      className={cn(
        "fixed top-16 flex flex-col h-[calc(100vh-4rem)] bg-background border-r transition-all duration-300 z-40 dark:bg-gray-900 dark:border-gray-700",
        variant === "drawer"
          ? cn(
              "left-0 w-64 md:hidden transform",
              isOpen ? "translate-x-0" : "-translate-x-full",
            )
          : "hidden md:flex md:w-16 lg:w-48 left-0",
        className,
      )}
      {...(variant === "drawer"
        ? {
            role: "dialog",
            "aria-modal": "true",
            "aria-hidden": !isOpen,
          }
        : {})}
    >
      <div className="flex flex-1 flex-col items-start gap-4 py-4 px-2 lg:px-4">
        {NAV_ITEMS.map((item) => {
          const isActive = isActiveRoute(pathname, item);
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 p-2 rounded-lg transition-colors duration-200 w-full group relative dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white",
                isActive
                  ? "bg-primary/10 text-primary font-medium border-l-4 border-primary dark:bg-gray-800 dark:text-white"
                  : "border-l-4 border-transparent hover:bg-accent",
              )}
            >
              <Icon
                className={cn(
                  "w-6 h-6 shrink-0",
                  isActive ? "text-primary" : "dark:text-gray-400",
                )}
              />
              <span className="md:hidden lg:block">{item.label}</span>
              {/* Rail-mode label: always visible while collapsed (md), hidden
                  once the sidebar expands (lg). */}
              <span className="hidden md:block lg:hidden absolute left-14 bg-popover text-popover-foreground px-2 py-1 rounded shadow-md text-xs z-50 whitespace-nowrap">
                {item.label}
              </span>
              {item.badge && notificationCount > 0 && (
                <div className="ml-auto shrink-0 bg-blue-500 text-white rounded-full min-w-[18px] h-4.5 flex items-center justify-center text-[10px] font-bold px-1 dark:bg-blue-600">
                  {notificationCount}
                </div>
              )}
            </Link>
          );
        })}
      </div>
      <div className="mt-auto w-full px-2 pb-4 pt-4 lg:px-4">
        <LogoutButton />
      </div>
    </nav>
  );
}
