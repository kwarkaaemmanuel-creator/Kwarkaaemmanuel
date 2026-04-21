import { useState } from "react";
import {
  useListTransactions,
  useCreateTransaction,
  useDeleteTransaction,
  getListTransactionsQueryKey,
  getGetDashboardSummaryQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Plus, Trash2, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { format } from "date-fns";
import { FullPageLoader, ErrorState } from "@/components/states";

const fmt = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default function Money() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useListTransactions();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: getListTransactionsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
  };
  const createTx = useCreateTransaction({ mutation: { onSuccess: invalidate } });
  const deleteTx = useDeleteTransaction({ mutation: { onSuccess: invalidate } });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    description: "",
    category: "",
    amount: "",
    kind: "expense" as "expense" | "income",
    occurredAt: new Date().toISOString().slice(0, 16),
  });

  if (isLoading) return <FullPageLoader />;
  if (error) return <ErrorState error={error as Error} />;

  const txns = data ?? [];
  const now = new Date();
  const monthTx = txns.filter((t) => {
    const d = new Date(t.occurredAt);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const income = monthTx.filter((t) => t.kind === "income").reduce((a, b) => a + b.amount, 0);
  const expense = monthTx.filter((t) => t.kind === "expense").reduce((a, b) => a + b.amount, 0);

  return (
    <div className="h-full overflow-y-auto p-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="font-serif text-3xl">Money</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {format(now, "MMMM yyyy")}
            </p>
          </div>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Add
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>New transaction</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Type</Label>
                    <Select
                      value={form.kind}
                      onValueChange={(v) =>
                        setForm({ ...form, kind: v as "income" | "expense" })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="expense">Expense</SelectItem>
                        <SelectItem value="income">Income</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label>Amount</Label>
                    <Input
                      type="number"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <Label>Description</Label>
                  <Input
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Category</Label>
                  <Input
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Date</Label>
                  <Input
                    type="datetime-local"
                    value={form.occurredAt}
                    onChange={(e) => setForm({ ...form, occurredAt: e.target.value })}
                  />
                </div>
              </div>
              <DialogFooter>
                <Button
                  onClick={async () => {
                    const amt = parseFloat(form.amount);
                    if (!form.description || !amt) return;
                    await createTx.mutateAsync({
                      data: {
                        description: form.description,
                        category: form.category || null,
                        amount: amt,
                        kind: form.kind,
                        occurredAt: new Date(form.occurredAt).toISOString(),
                      },
                    });
                    setForm({
                      description: "",
                      category: "",
                      amount: "",
                      kind: "expense",
                      occurredAt: new Date().toISOString().slice(0, 16),
                    });
                    setOpen(false);
                  }}
                >
                  Save
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-8">
          <div className="bg-card border border-border rounded-lg p-4">
            <div className="text-xs text-muted-foreground uppercase tracking-wider">In</div>
            <div className="font-serif text-2xl mt-1 text-emerald-600">{fmt(income)}</div>
          </div>
          <div className="bg-card border border-border rounded-lg p-4">
            <div className="text-xs text-muted-foreground uppercase tracking-wider">Out</div>
            <div className="font-serif text-2xl mt-1 text-rose-600">{fmt(expense)}</div>
          </div>
          <div className="bg-primary text-primary-foreground rounded-lg p-4">
            <div className="text-xs uppercase tracking-wider opacity-80">Net</div>
            <div className="font-serif text-2xl mt-1">{fmt(income - expense)}</div>
          </div>
        </div>

        <div className="space-y-2">
          {txns.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-3 bg-card border border-border rounded-lg p-3 hover:border-primary/30 transition-colors"
            >
              <div
                className={`h-9 w-9 rounded-full flex items-center justify-center ${
                  t.kind === "income"
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                {t.kind === "income" ? (
                  <ArrowUpRight className="h-4 w-4" />
                ) : (
                  <ArrowDownRight className="h-4 w-4" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium">{t.description}</div>
                <div className="text-xs text-muted-foreground">
                  {t.category ? `${t.category} · ` : ""}
                  {format(new Date(t.occurredAt), "MMM d")}
                </div>
              </div>
              <div
                className={`font-medium ${
                  t.kind === "income" ? "text-emerald-600" : "text-foreground"
                }`}
              >
                {t.kind === "income" ? "+" : "-"}
                {fmt(t.amount)}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => deleteTx.mutate({ id: t.id })}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {txns.length === 0 && (
            <div className="text-center py-8 text-muted-foreground text-sm">
              No transactions yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
