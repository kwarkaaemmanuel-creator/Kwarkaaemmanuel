import { Router, type IRouter } from "express";
import { db, preferencesTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import {
  GetPreferencesResponse,
  AddPreferenceBody,
  DeletePreferenceParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/preferences", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(preferencesTable)
    .orderBy(desc(preferencesTable.createdAt));
  res.json(GetPreferencesResponse.parse(rows));
});

router.post("/preferences", async (req, res): Promise<void> => {
  const parsed = AddPreferenceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [row] = await db.insert(preferencesTable).values(parsed.data).returning();
  res.status(201).json(row);
});

router.delete("/preferences/:id", async (req, res): Promise<void> => {
  const params = DeletePreferenceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db.delete(preferencesTable).where(eq(preferencesTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
