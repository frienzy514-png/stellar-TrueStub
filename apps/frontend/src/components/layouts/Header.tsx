"use client";

import Link from "next/link";
import { Bell, Menu, UserRound } from "lucide-react";
import { BrandLogo } from "@/components/brand/BrandMark";
import { Button } from "@/components/ui/button";
import { SearchHeader } from "@/components/layouts/SearchHeader";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import LanguageSwitcher from "@/components/language/LanguageSwitcher";
import { useTranslation } from "react-i18next";
import { ConnectionStatus } from "@/components/notifications/ConnectionStatus";

interface HeaderProps {
  onMenuClick?: () => void;
  isMenuOpen?: boolean;
}

export const Header = ({ onMenuClick, isMenuOpen = false }: HeaderProps) => {
  const { t } = useTranslation();
  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-50 border-b border-border bg-card">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex h-16 items-center gap-3 sm:gap-4">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                onClick={onMenuClick}
                aria-expanded={isMenuOpen}
                aria-controls="mobile-dashboard-navigation"
              >
                <Menu className="h-6 w-6" />
                <span className="sr-only">
                  {isMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                </span>
              </Button>

              <BrandLogo className="shrink-0 [&_span]:hidden sm:[&_span]:inline" />
            </div>

            <div className="min-w-0 flex-1 max-w-2xl">
              <SearchHeader />
            </div>

            {/* Right: language, theme, notifications, account */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <LanguageSwitcher />
              <ThemeToggle />

              <button
                type="button"
                className="rounded-md p-2 transition-colors hover:bg-accent"
                aria-label={t("header.notifications")}
              >
                <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </button>

              <Link
                href="/dashboard/profile"
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-accent"
              >
                <UserRound className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <span className="hidden md:inline">Account</span>
                <span className="sr-only md:hidden">Account</span>
              </Link>
            </div>
          </div>
        </div>
      </header>
      {/* Spacer div to prevent content from being hidden under fixed header */}
      <div className="h-16" />
      {/* WebSocket connection status pill — hidden when connected */}
      <ConnectionStatus />
    </>
  );
};


export default Header;
