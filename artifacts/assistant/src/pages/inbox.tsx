import { useState } from "react";
import {
  useListMessages,
  useSuggestReply,
  useSendReply,
  getListMessagesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sparkles, Send, Mail, MessageCircle, Smartphone, CheckCheck } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { FullPageLoader, ErrorState } from "@/components/states";

const CHANNEL_ICON = {
  whatsapp: MessageCircle,
  sms: Smartphone,
  email: Mail,
};

export default function Inbox() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useListMessages();
  const invalidate = () =>
    qc.invalidateQueries({ queryKey: getListMessagesQueryKey() });
  const suggest = useSuggestReply({ mutation: { onSuccess: invalidate } });
  const send = useSendReply({ mutation: { onSuccess: invalidate } });

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const messages = data ?? [];
  const selected = messages.find((m) => m.id === selectedId) ?? messages[0];

  return (
    <div className="h-full flex">
      <div className="w-96 border-r border-border overflow-y-auto">
        <div className="p-6 border-b border-border">
          <h1 className="font-serif text-2xl">Inbox</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Mashwave Ai drafts replies for you
          </p>
        </div>
        <div>
          {messages.map((m) => {
            const Icon = CHANNEL_ICON[m.channel];
            const isActive = selected?.id === m.id;
            return (
              <button
                key={m.id}
                onClick={() => {
                  setSelectedId(m.id);
                  setDraft(m.suggestedReply ?? "");
                }}
                className={`w-full text-left px-6 py-4 border-b border-border hover:bg-muted/40 transition-colors ${
                  isActive ? "bg-muted/60" : ""
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className="h-10 w-10 rounded-full flex items-center justify-center text-white text-sm font-medium shrink-0"
                    style={{ backgroundColor: m.avatarColor ?? "#3D5A80" }}
                  >
                    {m.sender.charAt(0)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{m.sender}</span>
                      <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2 mt-0.5">
                      {m.content}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="text-xs text-muted-foreground">
                        {formatDistanceToNow(new Date(m.receivedAt), {
                          addSuffix: true,
                        })}
                      </span>
                      {m.status === "replied" && (
                        <CheckCheck className="h-3 w-3 text-primary" />
                      )}
                      {m.status === "suggested" && (
                        <Sparkles className="h-3 w-3 text-amber-500" />
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 flex flex-col">
        {!selected ? (
          <div className="flex-1 flex items-center justify-center text-muted-foreground">
            Select a message
          </div>
        ) : (
          <>
            <div className="p-6 border-b border-border">
              <div className="flex items-center gap-3">
                <div
                  className="h-12 w-12 rounded-full flex items-center justify-center text-white font-medium"
                  style={{ backgroundColor: selected.avatarColor ?? "#3D5A80" }}
                >
                  {selected.sender.charAt(0)}
                </div>
                <div>
                  <h2 className="font-medium text-lg">{selected.sender}</h2>
                  <p className="text-xs text-muted-foreground capitalize">
                    {selected.channel} ·{" "}
                    {formatDistanceToNow(new Date(selected.receivedAt), {
                      addSuffix: true,
                    })}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="bg-muted/40 rounded-2xl rounded-tl-sm p-4 max-w-lg">
                <p className="whitespace-pre-wrap">{selected.content}</p>
              </div>
              {selected.status === "replied" && selected.suggestedReply && (
                <div className="bg-primary text-primary-foreground rounded-2xl rounded-tr-sm p-4 max-w-lg ml-auto mt-4">
                  <p className="whitespace-pre-wrap">{selected.suggestedReply}</p>
                  <p className="text-xs opacity-70 mt-2">Sent</p>
                </div>
              )}
            </div>

            {selected.status !== "replied" && (
              <div className="border-t border-border p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs uppercase tracking-wider text-muted-foreground">
                    Your reply
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={suggest.isPending}
                    onClick={async () => {
                      const updated = await suggest.mutateAsync({ id: selected.id });
                      setDraft(updated.suggestedReply ?? "");
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                    {suggest.isPending ? "Drafting..." : "Mashwave Ai, draft this"}
                  </Button>
                </div>
                <Textarea
                  value={draft || selected.suggestedReply || ""}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Write a reply, or let Mashwave Ai draft one..."
                  className="min-h-[100px] resize-none"
                />
                <div className="flex justify-end mt-3">
                  <Button
                    disabled={!(draft || selected.suggestedReply) || send.isPending}
                    onClick={async () => {
                      const reply = draft || selected.suggestedReply || "";
                      if (!reply.trim()) return;
                      await send.mutateAsync({
                        id: selected.id,
                        data: { reply },
                      });
                      setDraft("");
                    }}
                  >
                    <Send className="h-4 w-4 mr-2" />
                    Send
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
