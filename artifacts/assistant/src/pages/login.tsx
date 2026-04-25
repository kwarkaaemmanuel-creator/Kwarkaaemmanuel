import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Bot, Lock, Mail, User } from "lucide-react";
import type { AuthUser } from "@workspace/api-client-react";

interface LoginPageProps {
  onLoginSuccess: (user: AuthUser) => void;
}

type Mode = "login" | "signup";

export default function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function clearError() {
    if (error) setError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const body =
        mode === "login"
          ? { email, password }
          : { email, password, displayName: displayName.trim() || null };
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}) as Record<string, unknown>);
      if (res.ok && data?.authenticated && data?.user) {
        onLoginSuccess(data.user as AuthUser);
        return;
      }
      const message =
        typeof data?.error === "string"
          ? data.error
          : mode === "login"
            ? "Incorrect email or password."
            : "Could not create your account. Please try again.";
      setError(message);
    } catch {
      setError("Could not connect. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const submitDisabled =
    loading ||
    !email ||
    !password ||
    (mode === "signup" && password.length < 8);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-sm p-8 space-y-6">
        <div className="flex flex-col items-center gap-3">
          <div className="p-3 rounded-full bg-primary/10">
            <Bot className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Atlas</h1>
          <p className="text-sm text-muted-foreground text-center">
            {mode === "login"
              ? "Welcome back. Sign in to your account."
              : "Create an account to get started."}
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-3">
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="email"
                placeholder="Email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearError();
                }}
                className="pl-9"
                autoComplete="email"
                autoFocus
                required
                data-testid="login-email"
              />
            </div>
            {mode === "signup" && (
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Display name (optional)"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    clearError();
                  }}
                  className="pl-9"
                  autoComplete="name"
                  maxLength={80}
                  data-testid="signup-display-name"
                />
              </div>
            )}
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="password"
                placeholder={
                  mode === "signup"
                    ? "Password (8+ characters)"
                    : "Password"
                }
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearError();
                }}
                className="pl-9"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                required
                minLength={mode === "signup" ? 8 : undefined}
                data-testid="login-password"
              />
            </div>
            {error && (
              <p className="text-sm text-destructive" data-testid="login-error">
                {error}
              </p>
            )}
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={submitDisabled}
            data-testid="login-submit"
          >
            {loading
              ? mode === "login"
                ? "Signing in…"
                : "Creating account…"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </Button>
        </form>
        <div className="text-center text-sm text-muted-foreground">
          {mode === "login" ? (
            <>
              Don't have an account?{" "}
              <button
                type="button"
                className="text-primary font-medium hover:underline"
                onClick={() => {
                  setMode("signup");
                  setError("");
                }}
                data-testid="switch-to-signup"
              >
                Sign up
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                type="button"
                className="text-primary font-medium hover:underline"
                onClick={() => {
                  setMode("login");
                  setError("");
                }}
                data-testid="switch-to-login"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
