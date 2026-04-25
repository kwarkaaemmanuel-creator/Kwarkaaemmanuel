import { Router, type IRouter } from "express";
import { db, chatMessagesTable, preferencesTable } from "@workspace/db";
import { asc } from "drizzle-orm";
import {
  ListChatMessagesResponse,
  SendChatMessageBody,
  SendChatMessageResponse,
} from "@workspace/api-zod";
import { generateText } from "../lib/anthropic";
import { ASSISTANT_SYSTEM, buildAssistantContext } from "../lib/context";
import { aiRateLimit } from "../middlewares/rate-limit";

const router: IRouter = Router();

router.get("/assistant/chat", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(chatMessagesTable)
    .orderBy(asc(chatMessagesTable.createdAt));
  res.json(ListChatMessagesResponse.parse(rows));
});

router.post("/assistant/chat", aiRateLimit, async (req, res): Promise<void> => {
  const parsed = SendChatMessageBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const userContent = parsed.data.content;

  const [userRow] = await db
    .insert(chatMessagesTable)
    .values({ role: "user", content: userContent })
    .returning();

  const history = await db
    .select()
    .from(chatMessagesTable)
    .orderBy(asc(chatMessagesTable.createdAt));

  const ctx = await buildAssistantContext();

  const messages = history.slice(-20).map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content,
  }));

  let assistantText = "";
  try {
    assistantText = await generateText({
      system: `${ASSISTANT_SYSTEM}\n\nCURRENT CONTEXT:\n${ctx}\n\nIf the user shares a personal preference, habit, food they like, working style, family detail, or recurring routine, end your reply with a single line on its own: REMEMBER: <one short sentence summarizing the preference>`,
      messages,
      maxTokens: 1024,
    });
  } catch (err) {
    req.log.error({ err }, "AI assistant error");
    assistantText = "I'm having trouble reaching my reasoning service right now. Could you try again in a moment?";
  }

  // Extract REMEMBER: lines
  const rememberMatches = assistantText.match(/^REMEMBER:\s*(.+)$/gim);
  if (rememberMatches) {
    for (const m of rememberMatches) {
      const content = m.replace(/^REMEMBER:\s*/i, "").trim();
      if (content) {
        await db
          .insert(preferencesTable)
          .values({ content, category: "learned" });
      }
    }
    assistantText = assistantText.replace(/^REMEMBER:\s*.+$/gim, "").trim();
  }

  if (!assistantText) assistantText = "Got it.";

  const [assistantRow] = await db
    .insert(chatMessagesTable)
    .values({ role: "assistant", content: assistantText })
    .returning();

  res.json(
    SendChatMessageResponse.parse({ user: userRow, assistant: assistantRow }),
  );
});

router.delete("/assistant/chat", async (_req, res): Promise<void> => {
  await db.delete(chatMessagesTable);
  res.sendStatus(204);
});

export default router;
