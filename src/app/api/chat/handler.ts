import { getSystemPrompt } from "./prompt";
import { ChatRequest } from "./schema";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ModelMessage,
} from "ai";

const UNAVAILABLE = "The assistant is temporarily unavailable. Please try again in a moment.";

const INVALID = "The conversation is invalid. Please start a new conversation.";

const AUTOMATED = "This chat only answers questions sent from its page. Reload it and try again.";

/**
 * ZeroRouter replays a stored answer to an identical request instead of calling
 * a model. The starter and timeline questions are the same for every visitor, so
 * most first questions can skip the model. The resume is in the request, so an
 * edited resume never gets an old answer. A day is the longest it keeps one.
 */
const ANSWER_CACHE = {
  "X-ZeroRouter-Cache": "true",
  "X-ZeroRouter-Cache-TTL": "86400",
};

// The gateway also stores answers that finished empty, so a retry must replace the stored one.
const REFRESH_ANSWER = { ...ANSWER_CACHE, "X-ZeroRouter-Cache-Clear": "true" };

type ChatHandlerOptions = {
  /** Whether bot protection flags this request. Tests pass a fixed verdict. */
  isBot: () => Promise<boolean>;
};

async function flaggedAsBot(isBot: ChatHandlerOptions["isBot"]) {
  try {
    return await isBot();
  } catch (error) {
    // Fail open: a BotID outage or a project without OIDC should not take the chat down.
    console.error("Bot check failed; answering without it:", error);

    return false;
  }
}

/**
 * The chat route's handler. Route modules can only export handlers, so the
 * route builds this with the real bot check and tests inject a verdict.
 */
export function createChatHandler({ isBot }: ChatHandlerOptions) {
  return async function POST(req: Request) {
    let messages: ModelMessage[];
    let isRetry: boolean;

    try {
      const request = ChatRequest.safeParse(await req.json(), {
        // Caps carry their own message; structural problems get the generic one.
        error: () => INVALID,
      });

      if (!request.success) {
        return new Response(request.error.issues[0]?.message ?? INVALID, { status: 400 });
      }

      // ChatRequest already validates the supported UI parts and strips client metadata.
      messages = await convertToModelMessages(request.data.messages);
      isRetry = request.data.trigger === "regenerate-message";
    } catch {
      return new Response(INVALID, { status: 400 });
    }

    if (await flaggedAsBot(isBot)) {
      return new Response(AUTOMATED, { status: 403 });
    }

    let instructions: string;

    try {
      instructions = await getSystemPrompt(
        AbortSignal.any([req.signal, AbortSignal.timeout(10_000)]),
      );
    } catch {
      return new Response(UNAVAILABLE, { status: 503 });
    }

    const zerorouter = createOpenAICompatible({
      name: "zerorouter",
      baseURL: "https://router.lucasarango.space/v1",
      apiKey: process.env.ZEROROUTER_API_KEY,
    });

    const result = streamText({
      model: zerorouter("auto"),
      instructions,
      messages,
      abortSignal: req.signal,
      maxOutputTokens: 2_048,
      headers: isRetry ? REFRESH_ANSWER : ANSWER_CACHE,
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        // Provider errors can include internal details; visitors get a generic message.
        onError: () => UNAVAILABLE,
      }),
    });
  };
}
