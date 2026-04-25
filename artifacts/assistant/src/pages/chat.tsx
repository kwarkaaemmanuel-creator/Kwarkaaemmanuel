import { useState, useRef, useEffect } from "react";
import { 
  useListChatMessages, 
  useSendChatMessage, 
  useClearChat
} from "@workspace/api-client-react";
import { getListChatMessagesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { FullPageLoader, ErrorState, EmptyState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MessageSquare, Trash2, Send, Bot } from "lucide-react";
import { format } from "date-fns";
import type { ChatMessage } from "@workspace/api-client-react";

export default function Chat() {
  const { data: messages, isLoading, error } = useListChatMessages();
  const queryClient = useQueryClient();
  const [input, setInput] = useState("");
  const [optimisticMessages, setOptimisticMessages] = useState<ChatMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const clearChat = useClearChat({
    mutation: {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: getListChatMessagesQueryKey() })
    }
  });

  const sendMsg = useSendChatMessage({
    mutation: {
      onSuccess: (data) => {
        setOptimisticMessages([]); // Clear optimistic as we'll invalidate and refetch
        queryClient.invalidateQueries({ queryKey: getListChatMessagesQueryKey() });
      },
      onError: () => {
        setOptimisticMessages([]); // Revert on error
      }
    }
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, optimisticMessages]);

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const displayMessages = [...(messages || []), ...optimisticMessages];

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;

    const newMsg: ChatMessage = {
      id: Date.now(), // temporary
      role: "user",
      content: input,
      createdAt: new Date().toISOString()
    };

    setOptimisticMessages([newMsg]);
    sendMsg.mutate({ data: { content: input } });
    setInput("");
  };

  return (
    <div className="flex-1 flex flex-col h-[100dvh] md:h-auto overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b bg-background/95 backdrop-blur z-10 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-full bg-primary flex items-center justify-center text-primary-foreground shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-serif text-lg font-medium leading-none mb-1">Mashwave Ai App</h2>
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block animate-pulse" />
              Online
            </p>
          </div>
        </div>
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => {
            if(confirm("Clear entire conversation history?")) clearChat.mutate();
          }}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="h-4 w-4 mr-2" />
          Clear
        </Button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-6" ref={scrollRef}>
        <div className="max-w-3xl mx-auto space-y-6 flex flex-col justify-end min-h-full pb-4">
          {displayMessages.length === 0 ? (
            <div className="my-auto">
              <EmptyState 
                icon={MessageSquare}
                title="Start a conversation"
                description="Mashwave Ai remembers your preferences and helps you manage your schedule, money, and tasks."
              />
            </div>
          ) : (
            displayMessages.map((msg, i) => {
              const isUser = msg.role === "user";
              return (
                <div 
                  key={msg.id} 
                  className={`flex flex-col max-w-[80%] animate-in fade-in slide-in-from-bottom-2 duration-300 ${isUser ? "self-end items-end" : "self-start items-start"}`}
                >
                  <div 
                    className={`px-5 py-3.5 rounded-2xl ${
                      isUser 
                        ? "bg-primary text-primary-foreground rounded-br-sm shadow-sm" 
                        : "bg-card border shadow-sm rounded-bl-sm text-card-foreground"
                    }`}
                  >
                    <p className="leading-relaxed whitespace-pre-wrap text-[15px]">{msg.content}</p>
                  </div>
                  <span className="text-[11px] text-muted-foreground mt-1.5 px-1 font-medium">
                    {format(new Date(msg.createdAt), "h:mm a")}
                  </span>
                </div>
              );
            })
          )}
          {sendMsg.isPending && (
            <div className="flex flex-col max-w-[80%] self-start items-start animate-in fade-in">
              <div className="px-5 py-4 rounded-2xl bg-card border shadow-sm rounded-bl-sm flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50 animate-bounce [animation-delay:-0.3s]" />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50 animate-bounce [animation-delay:-0.15s]" />
                <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50 animate-bounce" />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="p-4 bg-background border-t shrink-0">
        <div className="max-w-3xl mx-auto relative flex items-center">
          <form onSubmit={handleSend} className="w-full flex gap-2">
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Mashwave Ai to add a task, check schedule, or draft an email..."
              className="flex-1 rounded-full px-6 py-6 bg-muted/50 border-transparent focus-visible:ring-primary shadow-inner text-base"
              disabled={sendMsg.isPending}
            />
            <Button 
              type="submit" 
              size="icon" 
              className="rounded-full h-12 w-12 shrink-0 bg-primary hover:bg-primary/90 text-primary-foreground shadow-md transition-transform active:scale-95"
              disabled={!input.trim() || sendMsg.isPending}
            >
              <Send className="h-5 w-5" />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}