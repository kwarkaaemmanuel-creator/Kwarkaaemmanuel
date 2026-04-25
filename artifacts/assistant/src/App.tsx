import { useState, useEffect } from "react";
import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import type { AuthUser } from "@workspace/api-client-react";

import Dashboard from "@/pages/dashboard";
import Chat from "@/pages/chat";
import Schedule from "@/pages/schedule";
import Tasks from "@/pages/tasks";
import Money from "@/pages/money";
import Stocks from "@/pages/stocks";
import Inbox from "@/pages/inbox";
import Preferences from "@/pages/preferences";
import Profile from "@/pages/profile";
import { AuthProvider } from "@/lib/auth-context";
import { WelcomeDialog } from "@/components/welcome-dialog";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if ((error as { status?: number })?.status === 401) return false;
        return failureCount < 3;
      },
    },
  },
});

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/chat" component={Chat} />
      <Route path="/schedule" component={Schedule} />
      <Route path="/tasks" component={Tasks} />
      <Route path="/money" component={Money} />
      <Route path="/stocks" component={Stocks} />
      <Route path="/inbox" component={Inbox} />
      <Route path="/preferences" component={Preferences} />
      <Route path="/profile" component={Profile} />
      <Route component={NotFound} />
    </Switch>
  );
}

type AuthState =
  | { kind: "checking" }
  | { kind: "authenticated"; user: AuthUser }
  | { kind: "unauthenticated" };

function App() {
  const [authState, setAuthState] = useState<AuthState>({ kind: "checking" });

  useEffect(() => {
    fetch("/api/auth/status", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        if (data?.authenticated && data?.user) {
          setAuthState({ kind: "authenticated", user: data.user as AuthUser });
        } else {
          setAuthState({ kind: "unauthenticated" });
        }
      })
      .catch(() => setAuthState({ kind: "unauthenticated" }));
  }, []);

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // ignore — we'll reset client state anyway
    }
    queryClient.clear();
    setAuthState({ kind: "unauthenticated" });
  }

  if (authState.kind === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-muted-foreground text-sm">Loading…</div>
      </div>
    );
  }

  if (authState.kind === "unauthenticated") {
    return (
      <>
        <LoginPage
          onLoginSuccess={(user) =>
            setAuthState({ kind: "authenticated", user })
          }
        />
        <Toaster />
      </>
    );
  }

  const setUser = (user: AuthUser) =>
    setAuthState({ kind: "authenticated", user });

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider value={{ user: authState.user, setUser }}>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <Layout user={authState.user} onLogout={handleLogout}>
              <Router />
            </Layout>
            <WelcomeDialog />
          </WouterRouter>
        </AuthProvider>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
