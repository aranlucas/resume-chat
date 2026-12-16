// Shared by the chat UI and its API route, so it stays free of server imports.

/** Limits for a public chat endpoint that spends a shared free-model key. */
export const CHAT_LIMITS = {
  /** Twelve questions and their answers. */
  messages: 24,
  questionChars: 1_000,
  /**
   * Text and reasoning in one answer. Answers stop at 2,048 output tokens,
   * roughly 8,000 characters, so this leaves room for long tokens.
   */
  answerChars: 16_000,
  /** One answer streams a step boundary, then a few reasoning and text parts. */
  answerParts: 16,
} as const;

export const CONVERSATION_FULL =
  "This conversation is full. Start a new conversation to keep asking.";
