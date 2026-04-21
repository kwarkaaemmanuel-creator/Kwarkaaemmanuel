import Anthropic from "@anthropic-ai/sdk";

const baseURL = process.env["AI_INTEGRATIONS_ANTHROPIC_BASE_URL"];
const apiKey = process.env["AI_INTEGRATIONS_ANTHROPIC_API_KEY"];

if (!baseURL || !apiKey) {
  throw new Error(
    "AI_INTEGRATIONS_ANTHROPIC_BASE_URL and AI_INTEGRATIONS_ANTHROPIC_API_KEY must be set",
  );
}

export const anthropic = new Anthropic({ baseURL, apiKey });

export const ASSISTANT_MODEL = "claude-haiku-4-5";

export async function generateText(opts: {
  system?: string;
  messages: { role: "user" | "assistant"; content: string }[];
  maxTokens?: number;
}): Promise<string> {
  const message = await anthropic.messages.create({
    model: ASSISTANT_MODEL,
    max_tokens: opts.maxTokens ?? 1024,
    system: opts.system,
    messages: opts.messages,
  });
  const block = message.content[0];
  if (block && block.type === "text") return block.text;
  return "";
}
