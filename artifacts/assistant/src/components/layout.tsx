import { Link, useLocation } from "wouter";
import {
  Home,
  MessageSquare,
  Calendar,
  CheckSquare,
  Wallet,
  TrendingUp,
  Inbox,
  Settings,
  UserCircle,
  Menu,
  LogOut,
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import type { AuthUser } from "@workspace/api-client-react";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: Home },
  { href: "/chat", label: "Mashwave Ai Chat", icon: MessageSquare },
  { href: "/schedule", label: "Schedule", icon: Calendar },
  { href: "/tasks", label: "Tasks", icon: CheckSquare },
  { href: "/money", label: "Money", icon: Wallet },
  { href: "/stocks", label: "Stocks", icon: TrendingUp },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/preferences", label: "Preferences", icon: Settings },
  { href: "/profile", label: "Profile", icon: UserCircle },
];

interface LayoutProps {
  children: React.ReactNode;
  user: AuthUser;
  onLogout: () => void;
}

export function Layout({ children, user, onLogout }: LayoutProps) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const NavLinks = () => (
    <nav className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const isActive = location === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 ${
              isActive
                ? "bg-primary text-primary-foreground font-medium shadow-sm"
                : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            }`}
          >
            <item.icon className={`h-5 w-5 ${isActive ? "text-primary-foreground" : "text-sidebar-foreground/60"}`} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const userInitial = (
    (user.displayName?.trim() || user.email).charAt(0) || "?"
  ).toUpperCase();

  const UserPanel = ({ compact = false }: { compact?: boolean }) => (
    <div
      className={`flex items-center gap-3 ${
        compact ? "p-3" : "p-4"
      } rounded-lg border border-sidebar-border/60 bg-sidebar-accent/30`}
      data-testid="user-panel"
    >
      <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
        <span className="text-sm font-medium text-primary">{userInitial}</span>
      </div>
      <div className="flex-1 min-w-0">
        <div
          className="text-sm font-medium truncate text-sidebar-foreground"
          data-testid="user-display-name"
        >
          {user.displayName?.trim() || user.email}
        </div>
        {user.displayName?.trim() ? (
          <div className="text-xs text-sidebar-foreground/60 truncate">
            {user.email}
          </div>
        ) : null}
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={onLogout}
        title="Sign out"
        aria-label="Sign out"
        data-testid="logout-button"
        className="h-8 w-8 shrink-0 text-sidebar-foreground/60 hover:text-sidebar-foreground"
      >
        <LogOut className="h-4 w-4" />
      </Button>
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col bg-sidebar border-r border-sidebar-border h-full">
        <div className="p-6 flex flex-col h-full">
          <div className="flex items-center gap-3 mb-8">
            <div className="h-8 w-8 rounded-full bg-primary flex items-center justify-center shadow-inner">
              <span className="text-primary-foreground font-serif font-bold text-lg leading-none">A</span>
            </div>
            <h1 className="font-serif text-xl font-semibold tracking-tight text-sidebar-foreground">Mashwave Ai App</h1>
          </div>
          <NavLinks />
          <div className="mt-auto pt-6">
            <UserPanel />
          </div>
        </div>
      </aside>

      {/* Mobile Header */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-background/80 backdrop-blur-md border-b z-50 flex items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-full bg-primary flex items-center justify-center shadow-inner">
            <span className="text-primary-foreground font-serif font-bold text-lg leading-none">A</span>
          </div>
          <h1 className="font-serif text-xl font-semibold tracking-tight">Mashwave Ai App</h1>
        </div>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden">
              <Menu className="h-6 w-6" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-64 bg-sidebar p-6 border-r-0 flex flex-col">
            <div className="mb-8 mt-4">
              <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">Navigation</h2>
              <NavLinks />
            </div>
            <div className="mt-auto">
              <UserPanel compact />
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Main Content */}
      <main className="flex-1 flex flex-col h-full relative overflow-hidden md:pt-0 pt-16">
        {children}
      </main>
    </div>
  );
}
