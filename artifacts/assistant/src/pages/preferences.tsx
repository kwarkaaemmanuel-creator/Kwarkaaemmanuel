import { useState } from "react";
import {
  useGetPreferences,
  useAddPreference,
  useDeletePreference,
  getGetPreferencesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, Trash2, Sparkles } from "lucide-react";
import { FullPageLoader, ErrorState } from "@/components/states";

export default function Preferences() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useGetPreferences();
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getGetPreferencesQueryKey() });
  const add = useAddPreference({ mutation: { onSuccess: invalidate } });
  const del = useDeletePreference({ mutation: { onSuccess: invalidate } });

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
      </div>
    </div>
  );
}
