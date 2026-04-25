import { useState } from "react";
import {
  useGetPreferences,
  useAddPreference,
  useDeletePreference,
  useLoadSampleData,
  useGetSampleDataStatus,
  useRemoveSampleData,
  getGetPreferencesQueryKey,
  getGetSampleDataStatusQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Trash2, Sparkles, Loader2, Eraser } from "lucide-react";
import { FullPageLoader, ErrorState } from "@/components/states";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";

export default function Preferences() {
  const qc = useQueryClient();
  const { setUser } = useAuth();
  const { toast } = useToast();
  const { data, isLoading, error } = useGetPreferences();
  const sampleStatus = useGetSampleDataStatus();
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getGetPreferencesQueryKey() });
  const invalidateSampleStatus = () =>
    qc.invalidateQueries({ queryKey: getGetSampleDataStatusQueryKey() });
  const add = useAddPreference({ mutation: { onSuccess: invalidate } });
  const del = useDeletePreference({
    mutation: {
      onSuccess: () => {
        invalidate();
        invalidateSampleStatus();
      },
    },
  });
  const loadSample = useLoadSampleData({
    mutation: {
      onSuccess: (result) => {
        setUser(result.user);
        qc.invalidateQueries();
        const totalCreated = Object.values(result.created).reduce(
          (a, b) => a + b,
          0,
        );
        toast({
          title:
            totalCreated > 0
              ? "Sample data loaded"
              : "Sample data already in place",
          description:
            totalCreated > 0
              ? "Look for items prefixed with 'Sample:' across the app — delete them anytime."
              : "We didn't add anything new — your sample items are still here from earlier.",
        });
      },
      onError: (err) => {
        toast({
          title: "Couldn't load sample data",
          description: (err as Error).message ?? "Try again in a moment.",
          variant: "destructive",
        });
      },
    },
  });
  const removeSample = useRemoveSampleData({
    mutation: {
      onSuccess: (result) => {
        qc.invalidateQueries();
        const parts: string[] = [];
        if (result.tasks)
          parts.push(`${result.tasks} task${result.tasks === 1 ? "" : "s"}`);
        if (result.events)
          parts.push(`${result.events} event${result.events === 1 ? "" : "s"}`);
        if (result.transactions)
          parts.push(
            `${result.transactions} transaction${result.transactions === 1 ? "" : "s"}`,
          );
        if (result.messages)
          parts.push(
            `${result.messages} message${result.messages === 1 ? "" : "s"}`,
          );
        if (result.preferences)
          parts.push(
            `${result.preferences} preference${result.preferences === 1 ? "" : "s"}`,
          );
        toast({
          title:
            result.total > 0
              ? "Sample data removed"
              : "No sample data to remove",
          description:
            result.total > 0
              ? `Deleted ${parts.join(", ")}.`
              : "Your data is already clean.",
        });
      },
      onError: (err) => {
        toast({
          title: "Couldn't remove sample data",
          description: (err as Error).message ?? "Try again in a moment.",
          variant: "destructive",
        });
      },
    },
  });

  const [content, setContent] = useState("");

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const prefs = data ?? [];
  const learned = prefs.filter((p) => p.category === "learned");
  const manual = prefs.filter((p) => p.category !== "learned");

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="max-w-2xl mx-auto">
        <div className="mb-8">
          <h1 className="font-serif text-3xl">What Mashwave Ai knows about you</h1>
          <p className="text-sm text-muted-foreground mt-2">
            Mashwave Ai learns from your conversations and uses these to give you better
            answers. You can add or remove anything here.
          </p>
        </div>

        <div className="bg-card border border-border rounded-lg p-4 mb-8">
          <div className="flex gap-2">
            <Input
              placeholder="e.g., I'm vegetarian, I prefer mornings free of meetings..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && content.trim()) {
                  add.mutate({ data: { content: content.trim(), category: null } });
                  setContent("");
                }
              }}
            />
            <Button
              onClick={() => {
                if (!content.trim()) return;
                add.mutate({ data: { content: content.trim(), category: null } });
                setContent("");
              }}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {manual.length > 0 && (
          <div className="mb-8">
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
              You told Mashwave Ai
            </h2>
            <div className="space-y-2">
              {manual.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 bg-card border border-border rounded-lg p-3"
                >
                  <span className="flex-1">{p.content}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => del.mutate({ id: p.id })}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {learned.length > 0 && (
          <div>
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
              <Sparkles className="h-3 w-3" />
              Learned from chat
            </h2>
            <div className="space-y-2">
              {learned.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 bg-muted/40 border border-border rounded-lg p-3"
                >
                  <span className="flex-1 text-sm">{p.content}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => del.mutate({ id: p.id })}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {prefs.length === 0 && (
          <div className="text-center py-12 text-muted-foreground text-sm">
            Mashwave Ai hasn't learned anything about you yet. Chat for a bit, or add
            preferences above.
          </div>
        )}

        <div className="mt-12 pt-8 border-t border-border">
          <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
            Just getting started?
          </h2>
          <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-4">
            <div className="h-10 w-10 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm">Load sample data</div>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                Drop a few clearly-labelled <span className="font-medium">Sample:</span> rows
                across tasks, your schedule, money, inbox, and preferences so you can
                see how the app feels with real content. They're regular rows — delete
                them whenever.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadSample.mutate()}
              disabled={loadSample.isPending}
              data-testid="preferences-load-sample"
              className="shrink-0"
            >
              {loadSample.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Load samples"
              )}
            </Button>
          </div>

          {sampleStatus.data && sampleStatus.data.total > 0 && (
            <div className="bg-card border border-border rounded-lg p-4 flex items-start gap-4 mt-3">
              <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center shrink-0">
                <Eraser className="h-5 w-5 text-muted-foreground" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm">Remove sample data</div>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  You still have {sampleStatus.data.total}{" "}
                  <span className="font-medium">Sample:</span>{" "}
                  {sampleStatus.data.total === 1 ? "row" : "rows"} across the app.
                  Clear them all in one click whenever you're ready for a clean slate.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => removeSample.mutate()}
                disabled={removeSample.isPending}
                data-testid="preferences-remove-sample"
                className="shrink-0"
              >
                {removeSample.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  "Remove sample data"
                )}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
