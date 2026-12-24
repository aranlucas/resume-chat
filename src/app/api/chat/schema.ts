// The chat's request body, after lucasarango.space's Ask schema. Visitors only
// type questions, so user messages are text. Assistant messages come back the
// way this route streamed them: step boundaries, reasoning and answer text.
// The caps stop a forged history from turning the route into a free model proxy.

import { z } from "zod";
import { CHAT_LIMITS, CONVERSATION_FULL } from "@/lib/chat-limits";

const QUESTION_TOO_LONG = `Keep questions under ${CHAT_LIMITS.questionChars.toLocaleString("en-US")} characters.`;

const ANSWER_TOO_LONG = "An earlier answer is too long to send back. Start a new conversation.";

type Part = { type: string; text?: string };

const textLength = (parts: readonly Part[]) =>
  parts.reduce((total, part) => total + (part.text?.length ?? 0), 0);

const userMessage = z.object({
  id: z.string(),
  role: z.literal("user"),
  parts: z
    .array(
      z.object({
        type: z.literal("text"),
        text: z
          .string()
          .min(1, "Send a question.")
          .max(CHAT_LIMITS.questionChars, QUESTION_TOO_LONG),
      }),
    )
    .min(1)
    .refine((parts) => parts.some((part) => part.text.trim() !== ""), "Send a question.")
    .refine((parts) => textLength(parts) <= CHAT_LIMITS.questionChars, QUESTION_TOO_LONG),
});

const state = z.enum(["streaming", "done"]).optional();

const assistantMessage = z.object({
  id: z.string(),
  role: z.literal("assistant"),
  parts: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("step-start") }),
        z.object({ type: z.literal("reasoning"), text: z.string(), state }),
        z.object({ type: z.literal("text"), text: z.string(), state }),
      ]),
    )
    .max(CHAT_LIMITS.answerParts, ANSWER_TOO_LONG)
    .refine((parts) => textLength(parts) <= CHAT_LIMITS.answerChars, ANSWER_TOO_LONG),
});

/** Parsing drops message metadata and provider metadata, which never reach the model. */
export const ChatRequest = z.object({
  /** The AI SDK sends this with every request; "Try again" regenerates. */
  trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
  messages: z
    .array(z.discriminatedUnion("role", [userMessage, assistantMessage]))
    .min(1)
    .max(CHAT_LIMITS.messages, CONVERSATION_FULL),
});
