import { Router, type IRouter } from "express";
import { db, tasksTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import {
  ListTasksResponse,
  CreateTaskBody,
  UpdateTaskBody,
  UpdateTaskParams,
  UpdateTaskResponse,
  DeleteTaskParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/tasks", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const rows = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.userId, userId))
    .orderBy(desc(tasksTable.createdAt));
  res.json(ListTasksResponse.parse(rows));
});

router.post("/tasks", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [row] = await db
    .insert(tasksTable)
    .values({ ...parsed.data, userId })
    .returning();
  res.status(201).json(row);
});

router.patch("/tasks/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = UpdateTaskParams.safeParse(req.params);
  const body = UpdateTaskBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const [row] = await db
    .update(tasksTable)
    .set(body.data)
    .where(
      and(eq(tasksTable.id, params.data.id), eq(tasksTable.userId, userId)),
    )
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(UpdateTaskResponse.parse(row));
});

router.delete("/tasks/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = DeleteTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db
    .delete(tasksTable)
    .where(
      and(eq(tasksTable.id, params.data.id), eq(tasksTable.userId, userId)),
    );
  res.sendStatus(204);
});

export default router;
