"use client";

import React from "react";
import Link from "next/link";

export interface TabBarItem {
  href: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
}

export interface BottomTabBarProps {
  items: TabBarItem[];
  className?: string;
}

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  items,
  className = "",
}) => {
  return (
    <nav
      aria-label="Mobile Navigation"
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-border px-1 sm:px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-lg ${className}`}
    >
      {items.map((item) => {
        const isActive = !!item.active;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] min-w-0 flex-1 py-1 px-1.5 rounded-sm transition-colors text-[10px] font-medium ${
              isActive
                ? "text-primary font-bold"
                : "text-text-muted hover:text-text"
            }`}
          >
            <span className={`shrink-0 ${isActive ? "text-primary" : "text-text-faint"}`}>
              {item.icon}
            </span>
            <span className="truncate max-w-full">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
};
