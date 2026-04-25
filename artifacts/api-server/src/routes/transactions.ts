import { Router, type IRouter } from "express";
import { db, transactionsTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import {
  ListTransactionsResponse,
  CreateTransactionBody,
  DeleteTransactionParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/transactions", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const rows = await db
    .select()
    .from(transactionsTable)
    .where(eq(transactionsTable.userId, userId))
    .orderBy(desc(transactionsTable.occurredAt));
  res.json(ListTransactionsResponse.parse(rows));
});

router.post("/transactions", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const parsed = CreateTransactionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [row] = await db
    .insert(transactionsTable)
    .values({ ...parsed.data, userId })
    .returning();
  res.status(201).json(row);
});

router.delete("/transactions/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = DeleteTransactionParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db
    .delete(transactionsTable)
    .where(
      and(
        eq(transactionsTable.id, params.data.id),
        eq(transactionsTable.userId, userId),
      ),
    );
  res.sendStatus(204);
});

export default router;
