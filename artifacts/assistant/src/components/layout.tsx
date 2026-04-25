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
  Menu
} from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";

const NAV_ITEMS = [
  { href: "/", label: "Today", icon: Home },
  { href: "/chat", label: "Atlas Chat", icon: MessageSquare },
  { href: "/schedule", label: "Schedule", icon: Calendar },
  { href: "/tasks", label: "Tasks", icon: CheckSquare },
  { href: "/money", label: "Money", icon: Wallet },
  { href: "/stocks", label: "Stocks", icon: TrendingUp },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/preferences", label: "Preferences", icon: Settings },
];

export function Layout({ children }: { children: React.ReactNode }) {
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

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col bg-sidebar border-r border-sidebar-border h-full">
        <div className="p-6">
          <div className="flex items-center gap-3 mb-8">
            <div className="h-8 w-8 rounded-full bg-primary flex items-center justify-center shadow-inner">
              <span className="text-primary-foreground font-serif font-bold text-lg leading-none">A</span>
            </div>
            <h1 className="font-serif text-xl font-semibold tracking-tight text-sidebar-foreground">Atlas</h1>
          </div>
          <NavLinks />
        </div>
      </aside>

      {/* Mobile Header */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-background/80 backdrop-blur-md border-b z-50 flex items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-full bg-primary flex items-center justify-center shadow-inner">
            <span className="text-primary-foreground font-serif font-bold text-lg leading-none">A</span>
          </div>
          <h1 className="font-serif text-xl font-semibold tracking-tight">Atlas</h1>
        </div>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden">
              <Menu className="h-6 w-6" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-64 bg-sidebar p-6 border-r-0">
            <div className="mb-8 mt-4">
              <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider mb-4">Navigation</h2>
              <NavLinks />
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