import { useEffect, useState } from "react";
import {
  useListEvents,
  useCreateEvent,
  useDeleteEvent,
  getListEventsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Calendar, MapPin, Plus, Trash2 } from "lucide-react";
import { format, isToday, isTomorrow } from "date-fns";
import { FullPageLoader, ErrorState } from "@/components/states";

function dateLabel(d: Date) {
  if (isToday(d)) return "Today";
  if (isTomorrow(d)) return "Tomorrow";
  return format(d, "EEEE, MMM d");
}

function extractError(err: unknown): string | null {
  if (!err) return null;
  if (typeof err === "object") {
    const e = err as {
      data?: { error?: string };
      response?: { data?: { error?: string } };
      message?: string;
    };
    return e.data?.error ?? e.response?.data?.error ?? e.message ?? null;
  }
  return null;
}

const EMPTY_FORM = { title: "", location: "", notes: "", startsAt: "" };

export default function Schedule() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useListEvents();
  const createEvent = useCreateEvent({
    mutation: {
      onSuccess: () =>
        qc.invalidateQueries({ queryKey: getListEventsQueryKey() }),
    },
  });
  const deleteEvent = useDeleteEvent({
    mutation: {
      onSuccess: () =>
        qc.invalidateQueries({ queryKey: getListEventsQueryKey() }),
    },
  });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [startsAtError, setStartsAtError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setForm(EMPTY_FORM);
      setTitleError(null);
      setStartsAtError(null);
      setSubmitError(null);
    }
  }, [open]);

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const events = data ?? [];
  const grouped = new Map<string, typeof events>();
  for (const e of events) {
    const key = dateLabel(new Date(e.startsAt));
    const arr = grouped.get(key) ?? [];
    arr.push(e);
    grouped.set(key, arr);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    const title = form.title.trim();
    let hasFieldError = false;
    if (title.length === 0) {
      setTitleError("Please enter a title.");
      hasFieldError = true;
    } else {
      setTitleError(null);
    }

    let startsAtIso: string | null = null;
    if (form.startsAt.trim().length === 0) {
      setStartsAtError("Please pick a date and time.");
      hasFieldError = true;
    } else {
      const parsed = new Date(form.startsAt);
      if (Number.isNaN(parsed.getTime())) {
        setStartsAtError("That date doesn't look right.");
        hasFieldError = true;
      } else {
        setStartsAtError(null);
        startsAtIso = parsed.toISOString();
      }
    }

    if (hasFieldError || startsAtIso === null) return;

    try {
      await createEvent.mutateAsync({
        data: {
          title,
          startsAt: startsAtIso,
          location: form.location.trim() ? form.location.trim() : null,
          notes: form.notes.trim() ? form.notes.trim() : null,
        },
      });
      setOpen(false);
    } catch (err) {
      setSubmitError(
        extractError(err) ?? "Could not save event. Please try again.",
      );
    }
  }

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="font-serif text-3xl">Schedule</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {events.length} upcoming
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Add event
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New event</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} noValidate>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="event-title">Title</Label>
                    <Input
                      id="event-title"
                      value={form.title}
                      onChange={(e) =>
                        setForm({ ...form, title: e.target.value })
                      }
                      aria-invalid={titleError ? true : undefined}
                    />
                    {titleError && (
                      <p className="text-sm text-destructive mt-1">
                        {titleError}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="event-when">When</Label>
                    <Input
                      id="event-when"
                      type="datetime-local"
                      value={form.startsAt}
                      onChange={(e) =>
                        setForm({ ...form, startsAt: e.target.value })
                      }
                      aria-invalid={startsAtError ? true : undefined}
                    />
                    {startsAtError && (
                      <p className="text-sm text-destructive mt-1">
                        {startsAtError}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="event-location">Location</Label>
                    <Input
                      id="event-location"
                      value={form.location}
                      onChange={(e) =>
                        setForm({ ...form, location: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="event-notes">Notes</Label>
                    <Textarea
                      id="event-notes"
                      value={form.notes}
                      onChange={(e) =>
                        setForm({ ...form, notes: e.target.value })
                      }
                    />
                  </div>
                  {submitError && (
                    <p
                      className="text-sm text-destructive"
                      role="alert"
                    >
                      {submitError}
                    </p>
                  )}
                </div>
                <DialogFooter className="mt-6">
                  <Button type="submit" disabled={createEvent.isPending}>
                    {createEvent.isPending ? "Saving…" : "Save"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {events.length === 0 ? (
          <div className="text-center py-16 text-muted-foreground">
            Nothing on the calendar yet.
          </div>
        ) : (
          <div className="space-y-8">
            {Array.from(grouped.entries()).map(([day, items]) => (
              <div key={day}>
                <h2 className="text-xs uppercase tracking-wider text-muted-foreground mb-3">
                  {day}
                </h2>
                <div className="space-y-3">
                  {items.map((e) => (
                    <div
                      key={e.id}
                      className="bg-card border border-border rounded-lg p-4 flex items-start justify-between gap-4 hover:border-primary/30 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <h3 className="font-medium">{e.title}</h3>
                        <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" />
                            {format(new Date(e.startsAt), "h:mm a")}
                          </span>
                          {e.location && (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5" />
                              {e.location}
                            </span>
                          )}
                        </div>
                        {e.notes && (
                          <p className="text-sm text-muted-foreground mt-2">
                            {e.notes}
                          </p>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => deleteEvent.mutate({ id: e.id })}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
