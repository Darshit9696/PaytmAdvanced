"use client";

import Link from "next/link";
import React, { useState } from "react";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  QrCode,
  Send,
  History,
  Store,
  User,
  LogOut,
  Menu,
  X,
  CreditCard,
} from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { NotificationBell } from "@/components/NotificationBell";
import { BottomTabBar, TabBarItem } from "@repo/ui/bottom-tab-bar";
import { ThemeToggle } from "@repo/ui";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const { data: session } = useSession();

  const userName = session?.user?.name || "User";

  const getPageTitle = (path: string) => {
    switch (path) {
      case "/dashboard":
        return "Dashboard";
      case "/dashboard/scan":
        return "Scan & Pay";
      case "/dashboard/transfer":
        return "Send Money";
      case "/dashboard/transactions":
        return "Transactions";
      case "/dashboard/merchant":
        return "Merchant Portal";
      case "/dashboard/profile":
        return "Account";
      case "/dashboard/on-ramp":
        return "Add Money";
      case "/dashboard/withdraw":
        return "Withdraw";
      default:
        return "Dashboard";
    }
  };

  const pageTitle = getPageTitle(pathname);

  // Mobile Bottom Tab Bar items
  const mobileTabItems: TabBarItem[] = [
    {
      href: "/dashboard",
      label: "Home",
      icon: <LayoutDashboard className="w-4 h-4" />,
      active: pathname === "/dashboard",
    },
    {
      href: "/dashboard/transfer",
      label: "Send",
      icon: <Send className="w-4 h-4" />,
      active: pathname === "/dashboard/transfer",
    },
    {
      href: "/dashboard/scan",
      label: "Scan",
      icon: <QrCode className="w-4 h-4" />,
      active: pathname === "/dashboard/scan",
    },
    {
      href: "/dashboard/transactions",
      label: "Activity",
      icon: <History className="w-4 h-4" />,
      active: pathname === "/dashboard/transactions",
    },
    {
      href: "/dashboard/profile",
      label: "Account",
      icon: <User className="w-4 h-4" />,
      active: pathname === "/dashboard/profile",
    },
  ];

  return (
    <div className="flex h-dvh bg-bg text-text font-sans overflow-hidden">
      
      {/* 1. DESKTOP SLIM LEFT RAIL */}
      <aside className="w-60 bg-surface border-r border-border flex flex-col p-4 hidden md:flex shrink-0">
        
        {/* Brand Header */}
        <Link href="/" className="flex items-center gap-2.5 px-3 py-2 mb-6 group rounded-sm">
          <div className="w-8 h-8 rounded-sm bg-primary text-primary-fg flex items-center justify-center font-bold text-sm tracking-tight shadow-xs select-none">
            P
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold tracking-tight text-text">PayPulse</span>
            <span className="text-xs text-text-muted">
              Personal account
            </span>
          </div>
        </Link>

        {/* Navigation Items */}
        <nav className="flex-1 space-y-1">
          <RailItem
            href="/dashboard"
            icon={<LayoutDashboard className="w-4 h-4" />}
            label="Dashboard"
            active={pathname === "/dashboard"}
          />
          <RailItem
            href="/dashboard/transfer"
            icon={<Send className="w-4 h-4" />}
            label="Send Money"
            active={pathname === "/dashboard/transfer"}
          />
          <RailItem
            href="/dashboard/scan"
            icon={<QrCode className="w-4 h-4" />}
            label="Scan & Pay"
            active={pathname === "/dashboard/scan"}
          />
          <RailItem
            href="/dashboard/transactions"
            icon={<History className="w-4 h-4" />}
            label="Transactions"
            active={pathname === "/dashboard/transactions"}
          />
          <RailItem
            href="/dashboard/merchant"
            icon={<Store className="w-4 h-4" />}
            label="Merchant Gateway"
            active={pathname === "/dashboard/merchant"}
          />
          <RailItem
            href="/dashboard/profile"
            icon={<User className="w-4 h-4" />}
            label="Profile"
            active={pathname === "/dashboard/profile"}
          />
        </nav>

        {/* Bottom User Profile Card & Logout */}
        <div className="pt-3 border-t border-border flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-full bg-primary-tint text-primary font-bold text-xs flex items-center justify-center shrink-0 aspect-square border border-primary/20 select-none">
                {userName.charAt(0).toUpperCase()}
              </div>
              <div className="truncate">
                <p className="text-xs font-semibold text-text truncate">{userName}</p>
                <p className="text-[10px] text-text-faint font-mono">Personal Account</p>
              </div>
            </div>

            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="p-1.5 text-text-faint hover:text-danger hover:bg-danger-tint rounded-sm transition-colors cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          <div className="text-[11px] text-amber-600/90 dark:text-amber-400/90 font-medium text-center select-none py-0.5">
            Simulator Mode • No Real Money
          </div>
        </div>
      </aside>

      {/* 2. MAIN WORKSPACE CONTAINER */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        
        {/* Top Header Bar */}
        <header className="relative bg-surface/90 backdrop-blur-xs border-b border-border px-4 sm:px-6 md:px-8 py-2.5 md:py-3 flex items-center justify-between z-40 shrink-0">
          
          {/* Mobile Brand Link */}
          <Link href="/" className="flex items-center gap-2 md:hidden min-h-[44px] pr-2">
            <div className="w-7 h-7 rounded-sm bg-primary text-primary-fg flex items-center justify-center font-bold text-xs select-none">
              P
            </div>
            <span className="text-sm font-bold text-text">PayPulse</span>
          </Link>

          {/* Desktop Breadcrumb Navigation */}
          <div className="hidden md:flex items-center gap-1.5 text-xs">
            <span className="text-text-muted font-medium">PayPulse</span>
            <span className="text-text-faint">/</span>
            <span className="text-text font-semibold">{pageTitle}</span>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <NotificationBell />
              <ThemeToggle variant="icon" />
            </div>

            {/* Mobile Drawer Menu Toggle */}
            <button
              onClick={() => setIsMobileDrawerOpen(!isMobileDrawerOpen)}
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center p-2 text-text-muted hover:text-text rounded-sm border border-border bg-surface cursor-pointer"
              aria-label="Toggle menu"
              aria-expanded={isMobileDrawerOpen}
            >
              {isMobileDrawerOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>

          {/* Mobile Full Menu Drawer (Overlay) */}
          {isMobileDrawerOpen && (
            <>
              <div
                className="fixed inset-0 top-full bg-[#0E1512]/30 backdrop-blur-[1px] z-30 md:hidden"
                onClick={() => setIsMobileDrawerOpen(false)}
                aria-hidden="true"
              />
              <div className="md:hidden absolute left-0 right-0 top-full max-h-[calc(100dvh-4.5rem)] overflow-y-auto bg-surface border-b border-border shadow-lg px-4 py-3 space-y-1 z-40 animate-in fade-in slide-in-from-top-2 duration-150">
                <RailItem
                  href="/dashboard"
                  icon={<LayoutDashboard className="w-4 h-4" />}
                  label="Dashboard"
                  active={pathname === "/dashboard"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />
                <RailItem
                  href="/dashboard/transfer"
                  icon={<Send className="w-4 h-4" />}
                  label="Send Money"
                  active={pathname === "/dashboard/transfer"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />
                <RailItem
                  href="/dashboard/scan"
                  icon={<QrCode className="w-4 h-4" />}
                  label="Scan & Pay"
                  active={pathname === "/dashboard/scan"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />
                <RailItem
                  href="/dashboard/transactions"
                  icon={<History className="w-4 h-4" />}
                  label="Transactions"
                  active={pathname === "/dashboard/transactions"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />
                <RailItem
                  href="/dashboard/merchant"
                  icon={<Store className="w-4 h-4" />}
                  label="Merchant Gateway"
                  active={pathname === "/dashboard/merchant"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />
                <RailItem
                  href="/dashboard/profile"
                  icon={<User className="w-4 h-4" />}
                  label="Account Profile"
                  active={pathname === "/dashboard/profile"}
                  onClick={() => setIsMobileDrawerOpen(false)}
                  mobile
                />

                <div className="pt-2 mt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-text-muted">Color theme</span>
                  <ThemeToggle variant="segmented" />
                </div>

                <div className="pt-2 border-t border-border flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-muted truncate min-w-0">Signed in as {userName}</span>
                  <button
                    onClick={() => signOut({ callbackUrl: "/login" })}
                    className="min-h-[44px] px-2 font-medium text-danger hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign out
                  </button>
                </div>
              </div>
            </>
          )}
        </header>

        {/* Main Content Body */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 md:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-8">
          <div className="max-w-[1100px] w-full" style={{ maxWidth: 1100 }}>
            {children}
          </div>
        </main>

        {/* 3. MOBILE BOTTOM TAB BAR */}
        <BottomTabBar items={mobileTabItems} />

      </div>
    </div>
  );
}

function RailItem({
  href,
  icon,
  label,
  active = false,
  onClick,
  mobile = false,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick?: () => void;
  mobile?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={`flex items-center gap-2.5 px-3 ${mobile ? "min-h-[44px] py-2.5 text-sm" : "py-2 text-xs"} rounded-sm font-medium transition-all duration-150 cursor-pointer ${
        active
          ? "bg-primary-tint text-primary font-semibold border-l-2 border-primary"
          : "text-text-muted hover:text-text hover:bg-surface-subtle"
      }`}
    >
      <span className={`shrink-0 transition-colors ${active ? "text-primary" : "text-text-faint"}`}>
        {icon}
      </span>
      <span>{label}</span>
    </Link>
  );
}
