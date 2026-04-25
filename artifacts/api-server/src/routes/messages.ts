import { Router, type IRouter } from "express";
import { db, inboxMessagesTable } from "@workspace/db";
import { desc, eq } from "drizzle-orm";
import {
  ListMessagesResponse,
  SuggestReplyParams,
  SendReplyParams,
  SendReplyBody,
} from "@workspace/api-zod";
import { generateText } from "../lib/anthropic";
import { ASSISTANT_SYSTEM, buildAssistantContext } from "../lib/context";
import { aiRateLimit } from "../middlewares/rate-limit";

const router: IRouter = Router();

router.get("/messages", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(inboxMessagesTable)
    .orderBy(desc(inboxMessagesTable.receivedAt));
  res.json(ListMessagesResponse.parse(rows));
});

router.post("/messages/:id/suggest-reply", aiRateLimit, async (req, res): Promise<void> => {
  const params = SuggestReplyParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [msg] = await db
    .select()
    .from(inboxMessagesTable)
    .where(eq(inboxMessagesTable.id, params.data.id));
  if (!msg) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const ctx = await buildAssistantContext();
  let suggested = "";
  try {
    suggested = await generateText({
      system: `${ASSISTANT_SYSTEM}\n\nThe user receives a message and wants you to draft a reply on their behalf. Match the tone of the incoming message (casual ${msg.channel} message). Keep it short, natural, and human — never robotic or overly formal. Do NOT include greetings like "Dear" or sign-offs. Just write the reply text. Use the user's data and preferences to make the reply specific and accurate.\n\nUSER CONTEXT:\n${ctx}`,
      messages: [
        {
          role: "user",
          content: `${msg.sender} sent me on ${msg.channel}: "${msg.content}"\n\nDraft a reply I can send.`,
        },
      ],
      maxTokens: 400,
    });
  } catch (err) {
    req.log.error({ err }, "AI suggest reply error");
    res.status(500).json({ error: "Could not generate reply" });
    return;
  }

  const [updated] = await db
    .update(inboxMessagesTable)
    .set({ suggestedReply: suggested.trim(), status: "suggested" })
    .where(eq(inboxMessagesTable.id, params.data.id))
    .returning();
  res.json(updated);
});

router.post("/messages/:id/send-reply", async (req, res): Promise<void> => {
  const params = SendReplyParams.safeParse(req.params);
  const body = SendReplyBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }
  const [updated] = await db
    .update(inboxMessagesTable)
    .set({
      suggestedReply: body.data.reply,
      status: "replied",
      repliedAt: new Date(),
    })
    .where(eq(inboxMessagesTable.id, params.data.id))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.json(updated);
});

export default router;
