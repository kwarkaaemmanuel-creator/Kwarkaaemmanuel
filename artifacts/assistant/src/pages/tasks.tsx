import { useState } from "react";
import {
  useListTasks,
  useCreateTask,
  useUpdateTask,
  useDeleteTask,
  getListTasksQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { FullPageLoader, ErrorState } from "@/components/states";

const PRIORITY_DOT: Record<string, string> = {
  high: "bg-red-500",
  medium: "bg-amber-500",
  low: "bg-emerald-500",
};

export default function Tasks() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useListTasks();
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getListTasksQueryKey() });
  const createTask = useCreateTask({ mutation: { onSuccess: invalidate } });
  const updateTask = useUpdateTask({ mutation: { onSuccess: invalidate } });
  const deleteTask = useDeleteTask({ mutation: { onSuccess: invalidate } });

  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high">("medium");
  const [dueAt, setDueAt] = useState("");

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const tasks = data ?? [];
  const open = tasks.filter((t) => !t.completed);
  const done = tasks.filter((t) => t.completed);

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="max-w-2xl mx-auto">
        <div className="mb-8">
          <h1 className="font-serif text-3xl">Tasks</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {open.length} open, {done.length} done
          </p>
        </div>

        <div className="bg-card border border-border rounded-lg p-4 mb-8 space-y-3">
          <Input
            placeholder="Add a task..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && title.trim()) {
                createTask.mutate({
                  data: {
                    title: title.trim(),
                    priority,
                    dueAt: dueAt ? new Date(dueAt).toISOString() : null,
                  },
                });
                setTitle("");
                setDueAt("");
              }
            }}
          />
          <div className="flex gap-2">
            <Select
              value={priority}
              onValueChange={(v) => setPriority(v as "low" | "medium" | "high")}
            >
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="flex-1"
            />
            <Button
              onClick={() => {
                if (!title.trim()) return;
                createTask.mutate({
                  data: {
                    title: title.trim(),
                    priority,
                    dueAt: dueAt ? new Date(dueAt).toISOString() : null,
                  },
                });
                setTitle("");
                setDueAt("");
              }}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="space-y-2 mb-8">
          {open.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-3 bg-card border border-border rounded-lg p-3 hover:border-primary/30 transition-colors"
            >
              <Checkbox
                checked={t.completed}
                onCheckedChange={(checked) =>
                  updateTask.mutate({
                    id: t.id,
                    data: { title: t.title, completed: !!checked },
                  })
                }
              />
              <span
                className={`w-1.5 h-1.5 rounded-full ${PRIORITY_DOT[t.priority ?? "medium"]}`}
              />
              <div className="flex-1 min-w-0">
                <div className="font-medium">{t.title}</div>
                {t.dueAt && (
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Due {format(new Date(t.dueAt), "EEE MMM d, h:mm a")}
                  </div>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => deleteTask.mutate({ id: t.id })}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {open.length === 0 && (
            <div className="text-center py-8 text-muted-foreground text-sm">
              All clear.
            </div>
          )}
        </div>

        {done.length > 0 && (
          <>
            <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
              Completed
            </h2>
            <div className="space-y-2 opacity-60">
              {done.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-3 bg-card border border-border rounded-lg p-3"
                >
                  <Checkbox
                    checked
                    onCheckedChange={() =>
                      updateTask.mutate({
                        id: t.id,
                        data: { title: t.title, completed: false },
                      })
                    }
                  />
                  <div className="flex-1 line-through">{t.title}</div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => deleteTask.mutate({ id: t.id })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
