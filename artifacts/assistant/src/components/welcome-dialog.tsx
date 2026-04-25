import { useState } from "react";
import {
  useCompleteWelcome,
  useLoadSampleData,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  MessageSquare,
  Calendar,
  CheckSquare,
  Wallet,
  Inbox,
  Sparkles,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";

const TOUR_ITEMS = [
  {
    icon: MessageSquare,
    label: "Mashwave Ai Chat",
    desc: "Ask anything — your assistant uses what it knows about you to answer.",
  },
  {
    icon: Calendar,
    label: "Schedule",
    desc: "Track upcoming events. The dashboard surfaces what's next.",
  },
  {
    icon: CheckSquare,
    label: "Tasks",
    desc: "Capture to-dos with priorities and due dates.",
  },
  {
    icon: Wallet,
    label: "Money",
    desc: "Log income and expenses to see your monthly picture.",
  },
  {
    icon: Inbox,
    label: "Inbox",
    desc: "Draft replies to messages with AI assistance.",
  },
];

export function WelcomeDialog() {
  const { user, setUser } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(true);

  const complete = useCompleteWelcome();
  const loadSample = useLoadSampleData();

  if (user.welcomedAt) return null;

  const isBusy = complete.isPending || loadSample.isPending;

  const refreshAll = () => {
    // Sample data may have touched several lists; invalidate everything.
    qc.invalidateQueries();
  };

  const handleSkip = async () => {
    try {
      const updated = await complete.mutateAsync();
      setUser(updated);
      setOpen(false);
    } catch (err) {
      toast({
        title: "Couldn't save",
        description: (err as Error).message ?? "Try again in a moment.",
        variant: "destructive",
      });
    }
  };

  const handleLoadSample = async () => {
    try {
      const result = await loadSample.mutateAsync();
      setUser(result.user);
      refreshAll();
      setOpen(false);
      toast({
        title: "Sample data loaded",
        description:
          "We added a few clearly-labelled demo items so you can poke around. Delete them anytime.",
      });
    } catch (err) {
      toast({
        title: "Couldn't load sample data",
        description: (err as Error).message ?? "Try again in a moment.",
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Don't allow closing without making a choice — user must click a button.
        if (next) setOpen(true);
      }}
    >
      <DialogContent
        className="sm:max-w-lg"
        data-testid="welcome-dialog"
        onPointerDownOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="font-serif text-2xl flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Welcome to Mashwave Ai
          </DialogTitle>
          <DialogDescription className="text-sm">
            A quick tour of what's inside, then we'll set you loose.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-3 my-2">
          {TOUR_ITEMS.map((item) => (
            <li key={item.label} className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-md bg-muted flex items-center justify-center shrink-0">
                <item.icon className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium">{item.label}</div>
                <div className="text-xs text-muted-foreground leading-relaxed">
                  {item.desc}
                </div>
              </div>
            </li>
          ))}
        </ul>

        <p className="text-xs text-muted-foreground bg-muted/50 rounded-md p-3 leading-relaxed">
          Want to see how it feels with a few items already in place? We can drop
          in a handful of clearly-labelled <span className="font-medium">Sample:</span> rows
          (a task, an event, two transactions, a message, a preference). They're
          just regular rows — delete them whenever.
        </p>

        <DialogFooter className="gap-2 sm:gap-2 flex-col sm:flex-row">
          <Button
            variant="ghost"
            onClick={handleSkip}
            disabled={isBusy}
            data-testid="welcome-skip"
          >
            Start fresh
          </Button>
          <Button
            onClick={handleLoadSample}
            disabled={isBusy}
            data-testid="welcome-load-sample"
          >
            {loadSample.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Try with sample data
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
