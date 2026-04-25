import { useEffect, useState } from "react";
import {
  useUpdateProfile,
  useChangePassword,
  useSetPassword,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";

const MAX_DISPLAY_NAME_LEN = 80;
const MIN_PASSWORD_LEN = 8;

function extractError(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === "object") {
    const e = err as {
      data?: { error?: string };
      response?: { data?: { error?: string } };
      message?: string;
    };
    return (
      e.data?.error ?? e.response?.data?.error ?? e.message ?? null
    );
  }
  return null;
}

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();

  const [displayName, setDisplayName] = useState(user.displayName ?? "");
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(user.displayName ?? "");
  }, [user.displayName]);

  const updateProfile = useUpdateProfile({
    mutation: {
      onSuccess: (updated) => {
        setUser(updated);
        setNameError(null);
        toast({ title: "Display name updated" });
      },
      onError: (err) => {
        setNameError(extractError(err) ?? "Could not update display name.");
      },
    },
  });

  const hasPassword = user.hasPassword;

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  function clearPasswordFields() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }

  const changePassword = useChangePassword({
    mutation: {
      onSuccess: () => {
        setPasswordError(null);
        clearPasswordFields();
        toast({ title: "Password changed" });
      },
      onError: (err) => {
        setPasswordError(extractError(err) ?? "Could not change password.");
      },
    },
  });

  const setPasswordMutation = useSetPassword({
    mutation: {
      onSuccess: () => {
        setPasswordError(null);
        clearPasswordFields();
        setUser({ ...user, hasPassword: true });
        toast({ title: "Password set" });
      },
      onError: (err) => {
        setPasswordError(extractError(err) ?? "Could not set password.");
      },
    },
  });

  const trimmedName = displayName.trim();
  const currentName = user.displayName?.trim() ?? "";
  const nameDirty = trimmedName !== currentName;
  const nameTooLong = trimmedName.length > MAX_DISPLAY_NAME_LEN;

  function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    if (!nameDirty || nameTooLong) return;
    setNameError(null);
    updateProfile.mutate({
      data: { displayName: trimmedName.length === 0 ? null : trimmedName },
    });
  }

  function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    if (currentPassword.length === 0) {
      setPasswordError("Please enter your current password.");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LEN) {
      setPasswordError(
        `New password must be at least ${MIN_PASSWORD_LEN} characters.`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("New password must be different from the current one.");
      return;
    }
    changePassword.mutate({
      data: { currentPassword, newPassword },
    });
  }

  function handleSetPassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < MIN_PASSWORD_LEN) {
      setPasswordError(
        `Password must be at least ${MIN_PASSWORD_LEN} characters.`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Passwords do not match.");
      return;
    }
    setPasswordMutation.mutate({
      data: { newPassword },
    });
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="max-w-2xl mx-auto space-y-8">
        <div>
          <h1 className="font-serif text-3xl">Profile & account</h1>
          <p className="text-sm text-muted-foreground mt-2">
            Update how Mashwave Ai addresses you and rotate your password.
          </p>
        </div>

        <section
          className="bg-card border border-border rounded-lg p-6"
          data-testid="profile-section"
        >
          <h2 className="font-serif text-xl mb-1">Profile</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Your email is used to sign in and cannot be changed here.
          </p>

          <form onSubmit={handleSaveName} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                value={user.email}
                disabled
                readOnly
                data-testid="profile-email"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="displayName">Display name</Label>
              <Input
                id="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="What should Mashwave Ai call you?"
                maxLength={MAX_DISPLAY_NAME_LEN}
                data-testid="profile-display-name"
              />
              <p className="text-xs text-muted-foreground">
                Leave blank to use your email address.
              </p>
            </div>

            {nameError ? (
              <p
                className="text-sm text-destructive"
                data-testid="profile-name-error"
              >
                {nameError}
              </p>
            ) : null}

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={
                  !nameDirty || nameTooLong || updateProfile.isPending
                }
                data-testid="profile-save-name"
              >
                {updateProfile.isPending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        </section>

        {hasPassword ? (
          <section
            className="bg-card border border-border rounded-lg p-6"
            data-testid="password-section"
          >
            <h2 className="font-serif text-xl mb-1">Change password</h2>
            <p className="text-sm text-muted-foreground mb-4">
              You'll stay signed in on this device after changing your password.
            </p>

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="currentPassword">Current password</Label>
                <Input
                  id="currentPassword"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  data-testid="password-current"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="newPassword">New password</Label>
                <Input
                  id="newPassword"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LEN}
                  data-testid="password-new"
                />
                <p className="text-xs text-muted-foreground">
                  At least {MIN_PASSWORD_LEN} characters.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  data-testid="password-confirm"
                />
              </div>

              {passwordError ? (
                <p
                  className="text-sm text-destructive"
                  data-testid="password-error"
                >
                  {passwordError}
                </p>
              ) : null}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={changePassword.isPending}
                  data-testid="password-submit"
                >
                  {changePassword.isPending ? "Updating…" : "Update password"}
                </Button>
              </div>
            </form>
          </section>
        ) : (
          <section
            className="bg-card border border-border rounded-lg p-6"
            data-testid="set-password-section"
          >
            <h2 className="font-serif text-xl mb-1">Set a password</h2>
            <p className="text-sm text-muted-foreground mb-4">
              You signed in with Google, so your account doesn't have a password
              yet. Set one to keep email + password sign-in as a backup.
            </p>

            <form onSubmit={handleSetPassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="newPassword">New password</Label>
                <Input
                  id="newPassword"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD_LEN}
                  data-testid="set-password-new"
                />
                <p className="text-xs text-muted-foreground">
                  At least {MIN_PASSWORD_LEN} characters.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Confirm new password</Label>
                <Input
                  id="confirmPassword"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  data-testid="set-password-confirm"
                />
              </div>

              {passwordError ? (
                <p
                  className="text-sm text-destructive"
                  data-testid="set-password-error"
                >
                  {passwordError}
                </p>
              ) : null}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={setPasswordMutation.isPending}
                  data-testid="set-password-submit"
                >
                  {setPasswordMutation.isPending ? "Saving…" : "Set password"}
                </Button>
              </div>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
