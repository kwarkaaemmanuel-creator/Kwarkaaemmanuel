import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function FullPageLoader() {
  return (
    <div className="flex h-screen w-full items-center justify-center bg-background">
      <Loader2 className="h-8 w-8 animate-spin text-primary opacity-50" />
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error | null; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <div className="rounded-full bg-destructive/10 p-4 mb-4">
        <AlertCircle className="h-8 w-8 text-destructive" />
      </div>
      <h3 className="text-lg font-serif mb-2">Something went wrong</h3>
      <p className="text-muted-foreground text-sm max-w-sm mb-6">
        {error?.message || "An unexpected error occurred while loading your data."}
      </p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ 
  icon: Icon, 
  title, 
  description, 
  action 
}: { 
  icon: any; 
  title: string; 
  description: string; 
  action?: React.ReactNode 
}) {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-4 text-center bg-card/50 rounded-xl border border-dashed border-border/50">
      <div className="rounded-full bg-muted p-4 mb-5">
        <Icon className="h-6 w-6 text-muted-foreground" strokeWidth={1.5} />
      </div>
      <h3 className="text-lg font-serif font-medium mb-2">{title}</h3>
      <p className="text-muted-foreground text-sm max-w-sm mb-6">
        {description}
      </p>
      {action}
    </div>
  );
}