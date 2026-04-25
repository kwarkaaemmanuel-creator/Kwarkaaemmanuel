import { Router, type IRouter } from "express";
import { db, eventsTable } from "@workspace/db";
import { and, asc, eq } from "drizzle-orm";
import {
  ListEventsResponse,
  CreateEventBody,
  UpdateEventBody,
  UpdateEventParams,
  UpdateEventResponse,
  DeleteEventParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

router.get("/events", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const rows = await db
    .select()
    .from(eventsTable)
    .where(eq(eventsTable.userId, userId))
    .orderBy(asc(eventsTable.startsAt));
  res.json(ListEventsResponse.parse(rows));
});

router.post("/events", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const parsed = CreateEventBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [row] = await db
    .insert(eventsTable)
    .values({ ...parsed.data, userId })
    .returning();
  res.status(201).json(row);
});

router.patch("/events/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = UpdateEventParams.safeParse(req.params);
  const body = UpdateEventBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const [row] = await db
    .update(eventsTable)
    .set(body.data)
    .where(
      and(eq(eventsTable.id, params.data.id), eq(eventsTable.userId, userId)),
    )
    .returning();
  if (!row) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(UpdateEventResponse.parse(row));
});

router.delete("/events/:id", async (req, res): Promise<void> => {
  const userId = req.user!.id;
  const params = DeleteEventParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  await db
    .delete(eventsTable)
    .where(
      and(eq(eventsTable.id, params.data.id), eq(eventsTable.userId, userId)),
    );
  res.sendStatus(204);
});

export default router;
