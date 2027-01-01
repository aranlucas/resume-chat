"use client";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/conversation";
import { ThemeToggle } from "@/components/theme-toggle";
import { CHAT_LIMITS, CONVERSATION_FULL } from "@/lib/chat-limits";
import { downloadChat } from "@/lib/download-chat";
import type { Profile } from "@/lib/profile";
import { cn } from "cn";
import { Chat, useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { DownloadIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";

// Streamdown is heavy, so it loads with the first question rather than the page.
const loadMessageResponse = () =>
  import("@/components/message-response").then((module) => module.MessageResponse);

const MessageResponse = dynamic(loadMessageResponse);

type PartialReason = "length" | "interrupted" | "stopped";

const createChat = (
  onPartial: (messageId: string, reason: PartialReason) => void,
  messages: UIMessage[] = [],
) =>
  new Chat({
    messages,
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    onFinish: ({ message, finishReason, isAbort, isError }) => {
      // Only a normal stop confirms a complete answer. Stop snapshots the text before aborting.
      if (!isAbort && hasText(message) && (isError || finishReason !== "stop")) {
        onPartial(message.id, finishReason === "length" ? "length" : "interrupted");
      }
    },
  });

type ProfileChatProps = { profile: Profile };

type ProfilePanelProps = {
  profile: Profile;
  hidden: boolean;
  onAsk: (question: string) => void;
  disabled: boolean;
};

type ProfileHeroProps = { profile: Profile };

type ProfileLinksProps = { profile: Profile; className?: string };

type ExperienceProps = {
  profile: Profile;
  onAsk: (question: string) => void;
  disabled: boolean;
  className?: string;
};

type StartersProps = { onAsk: (question: string) => void };

type TranscriptProps = {
  messages: UIMessage[];
  status: string;
  error: Error | undefined;
  ref: React.Ref<HTMLDivElement>;
  partialAnswers: ReadonlyMap<string, PartialReason>;
  onRetry: () => void;
};

type RecoveryProps = { onRetry: () => void; children: string };

type MessageProps = {
  message: UIMessage;
  isFirst: boolean;
  isStreaming: boolean;
  isPartial: boolean;
};

export function ProfileChat({ profile }: ProfileChatProps) {
  const transcriptRef = useRef<HTMLDivElement>(null);
  // A download can include more than one interrupted answer, even after follow-ups.
  const [partialAnswers, setPartialAnswers] = useState(() => new Map<string, PartialReason>());

  const markPartial = (id: string, reason: PartialReason) => {
    setPartialAnswers((previous) => new Map(previous).set(id, reason));
  };

  const [chat, setChat] = useState(() => createChat(markPartial));

  const { messages, status, error, sendMessage, stop, regenerate } = useChat({
    chat,
    throttle: 50,
  });

  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const isLoading = status === "submitted" || status === "streaming";
  const hasMessages = messages.length > 0;
  // The route refuses longer histories, so a full conversation takes no new questions.
  const isFull = messages.length >= CHAT_LIMITS.messages;

  // Abort can take time to settle. Leave any late chunks on the old Chat.
  const replaceChat = (history: UIMessage[]) => {
    stop().catch(console.error.bind(console, "Failed to stop the response"));
    const last = history.at(-1);

    if (!last) {
      setPartialAnswers(new Map());
    } else if (last.role === "assistant") {
      markPartial(last.id, "stopped");
    }

    setChat(createChat(markPartial, history));
    inputRef.current?.focus();
  };

  const ask = (text: string) => {
    if (!text.trim() || isLoading || isFull) {
      return;
    }

    loadMessageResponse().catch(
      console.error.bind(console, "Failed to load the response renderer"),
    );
    sendMessage({ text: text.trim() }).catch(
      console.error.bind(console, "Failed to send the message"),
    );
  };

  // Suggested questions leave a half-typed one in the box.
  const askTyped = () => {
    if (!isLoading && !isFull) {
      ask(input);
      setInput("");
      // Stop takes the place of Ask, so focus on the button would be lost.
      inputRef.current?.focus();
    }
  };

  // The pressed button goes away or is disabled. Only a keyboard user needs the focus moved: on a
  // phone it would open the keyboard over the answer.
  const restoreKeyboardFocus = () => {
    if (document.activeElement?.matches("button:focus-visible")) {
      inputRef.current?.focus();
    }
  };

  const askSuggested = (question: string) => {
    restoreKeyboardFocus();
    ask(question);
  };

  return (
    <div className="lg:grid lg:h-dvh lg:grid-cols-chat">
      <ProfilePanel
        profile={profile}
        hidden={hasMessages}
        onAsk={askSuggested}
        disabled={isLoading || isFull}
      />

      <section className={cn("flex flex-col lg:h-dvh lg:min-h-0", hasMessages && "h-dvh")}>
        <header
          className={cn(
            "flex-wrap items-center gap-1 px-5 py-3 sm:px-8 lg:flex",
            hasMessages ? "flex" : "hidden",
          )}
        >
          {hasMessages && (
            <p className="text-sm font-semibold sm:text-base lg:hidden">{profile.name}</p>
          )}
          <div className="ms-auto flex items-center gap-1">
            {hasMessages && (
              <>
                <button
                  type="button"
                  disabled={isLoading}
                  title="Download chat as Markdown"
                  onClick={() => {
                    if (transcriptRef.current) {
                      downloadChat(transcriptRef.current);
                    }
                  }}
                  className="inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-md text-sm text-slate hover:enabled:text-ink disabled:opacity-50 sm:px-3"
                >
                  <DownloadIcon aria-hidden="true" className="size-4" />
                  <span className="sr-only sm:not-sr-only">Download chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => replaceChat([])}
                  className="rounded-md px-1 py-2 text-sm text-slate hover:text-ink sm:px-3"
                >
                  New conversation
                </button>
              </>
            )}
            <ThemeToggle />
          </div>
          {hasMessages && <ProfileLinks profile={profile} className="w-full gap-x-4 lg:hidden" />}
        </header>

        {hasMessages ? (
          <Conversation className="min-h-0">
            <ConversationContent className="mx-auto flex w-full max-w-176 flex-col px-5 sm:px-8">
              <Transcript
                messages={messages}
                status={status}
                error={error}
                ref={transcriptRef}
                partialAnswers={partialAnswers}
                onRetry={() => {
                  restoreKeyboardFocus();
                  regenerate().catch(console.error.bind(console, "Failed to retry the response"));
                }}
              />
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>
        ) : (
          <div className="flex flex-1 flex-col lg:min-h-0 lg:overflow-y-auto">
            <div className="mx-auto flex w-full max-w-176 flex-1 flex-col px-5 sm:px-8">
              <Starters onAsk={askSuggested} />
            </div>
          </div>
        )}

        <div className="sticky inset-be-0 bg-paper px-5 pbs-2 pbe-4 sm:px-8">
          <form
            className="mx-auto flex max-w-176 items-end gap-2 rounded-lg border bg-sheet p-2 transition-colors focus-within:border-cobalt"
            onSubmit={(e) => {
              e.preventDefault();
              askTyped();
            }}
          >
            <label htmlFor="question" className="sr-only">
              Your question
            </label>
            <textarea
              ref={inputRef}
              id="question"
              name="question"
              rows={1}
              placeholder="Ask about experience, projects, or skills"
              className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-base outline-none placeholder:text-slate"
              maxLength={CHAT_LIMITS.questionChars}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  askTyped();
                }
              }}
              autoComplete="off"
            />
            {isLoading ? (
              <button
                type="button"
                onClick={() => replaceChat(structuredClone(messages))}
                className="h-10 shrink-0 rounded-md border px-4 text-sm font-semibold text-ink hover:bg-cobalt-wash"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() || isFull}
                className="h-10 shrink-0 rounded-md bg-cobalt px-5 text-sm font-semibold text-sheet transition-opacity disabled:opacity-40"
              >
                Ask
              </button>
            )}
          </form>
          <p className="mx-auto mbs-2 max-w-176 px-1 text-13px text-slate">
            Answers come from my resume via a free AI model and can be wrong.{" "}
            <a
              href="/resume"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold underline underline-offset-2 hover:text-ink"
            >
              Check the resume
            </a>{" "}
            ·{" "}
            <a
              href="https://github.com/aranlucas/resume-chat"
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-ink"
            >
              How it&apos;s built
            </a>
          </p>
        </div>
      </section>
      {!hasMessages && (
        <Experience
          profile={profile}
          onAsk={askSuggested}
          disabled={isLoading}
          className="px-5 pbe-10 sm:px-8 lg:hidden"
        />
      )}
    </div>
  );
}

function ProfilePanel({ profile, hidden, onAsk, disabled }: ProfilePanelProps) {
  return (
    <aside
      className={cn(
        "lg:flex lg:flex-col lg:overflow-y-auto lg:border-e lg:px-10 lg:pbs-14 lg:pbe-10",
        hidden && "hidden",
      )}
    >
      <ProfileHero profile={profile} />
      <Experience profile={profile} onAsk={onAsk} disabled={disabled} className="hidden lg:block" />
    </aside>
  );
}

function ProfileHero({ profile }: ProfileHeroProps) {
  return (
    <div className="px-5 pbs-10 sm:px-8 lg:p-0">
      <div className="relative">
        <div className="absolute inset-e-0 inset-bs-0 lg:hidden">
          <ThemeToggle />
        </div>
        <h1 className="text-hero leading-hero font-bold tracking-hero">
          Lucas
          <br />
          Arango
        </h1>
      </div>
      <p className="mbs-6 max-w-34ch text-17px leading-relaxed text-slate">
        Senior software engineer in {profile.location}. Ten years at DoorDash, AWS, and Amazon. I
        led engineering on Ask DoorDash&apos;s grocery agent, which turns recipes and photos into
        carts.
      </p>

      <ProfileLinks profile={profile} className="mbs-5" />
    </div>
  );
}

function ProfileLinks({ profile, className }: ProfileLinksProps) {
  return (
    <div className={cn("flex flex-wrap gap-x-5 gap-y-2 text-sm", className)}>
      {[...profile.links, { label: "Resume", href: "/resume" }].map((l) => (
        <a
          key={l.label}
          href={l.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-slate hover:text-cobalt"
        >
          {l.label}
        </a>
      ))}
    </div>
  );
}

function Experience({ profile, onAsk, disabled, className }: ExperienceProps) {
  return (
    <div className={className}>
      <h2 className="mbs-10 text-sm font-semibold">Experience</h2>
      <ol className="mbs-3 border-bs">
        {profile.roles.map((r) => (
          <li
            key={`${r.company} ${r.years}`}
            className="group relative grid grid-cols-experience gap-x-3 border-be py-3.5"
          >
            <span className="row-span-3 pbs-px text-sm text-slate tabular-nums">{r.years}</span>
            <p className="font-semibold group-hover:text-cobalt group-has-[:focus-visible]:text-cobalt">
              {r.company}
            </p>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAsk(r.question)}
              title={r.question}
              className="self-start pbs-px text-sm font-medium text-slate group-hover:text-cobalt group-has-[:focus-visible]:text-cobalt after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-cobalt disabled:cursor-not-allowed"
            >
              Ask<span className="sr-only"> about {r.company}</span>{" "}
              <span aria-hidden="true">→</span>
            </button>
            <p className="col-span-2 col-start-2 text-sm text-slate">{r.role}</p>
            {r.note && (
              <p className="col-span-2 col-start-2 mbs-1 text-sm leading-snug">{r.note}</p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

const STARTERS = [
  "Why would Lucas be a strong hire for an AI agents team?",
  "How did the Ask DoorDash grocery agent go from prototype to launch?",
  "What kind of engineering work is he strongest at?",
  "What languages and platforms does he work in?",
];

function Starters({ onAsk }: StartersProps) {
  return (
    <div className="flex flex-1 flex-col justify-end py-6 lg:pbs-16">
      <p className="max-w-46ch text-17px leading-relaxed text-slate">
        Ask what you&apos;d ask me on a first call. Answers come from my resume, so you can skip the
        skim.
      </p>
      <ul className="mbs-6 border-bs">
        {STARTERS.map((q) => (
          <li key={q} className="border-be">
            <button
              type="button"
              onClick={() => onAsk(q)}
              className="w-full py-4 text-start text-xl leading-snug font-semibold tracking-micro hover:text-cobalt sm:text-2xl"
            >
              {q}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Transcript({ ref, messages, status, error, partialAnswers, onRetry }: TranscriptProps) {
  const last = messages.at(-1);
  const isLoading = status === "submitted" || status === "streaming";
  const isAnswered = last?.role === "assistant" && hasText(last);

  const isWaiting = isLoading && !isAnswered;

  // A response can finish without visible text: an empty provider reply, reasoning
  // that used the whole token budget, or a stop before the first word.
  const isUnanswered = status === "ready" && !isAnswered;
  const partialReason = status === "ready" && isAnswered ? partialAnswers.get(last.id) : undefined;

  return (
    <div ref={ref} className="flex flex-col pbs-4 pbe-8">
      {messages.map((message, index) => (
        <Message
          key={message.id}
          message={message}
          isFirst={index === 0}
          isPartial={partialAnswers.has(message.id)}
          isStreaming={status === "streaming" && message === last}
        />
      ))}

      {isWaiting && <Thinking />}

      {error && (
        <Recovery onRetry={onRetry}>
          {/* A lost connection is a TypeError with the browser's own wording. */}
          {(!(error instanceof TypeError) && error.message) || "The answer didn't come through."}
        </Recovery>
      )}

      {isUnanswered && <Recovery onRetry={onRetry}>No answer came through.</Recovery>}

      {partialReason === "interrupted" && (
        <Recovery onRetry={onRetry}>This answer may be incomplete.</Recovery>
      )}

      {status === "ready" && messages.length >= CHAT_LIMITS.messages && (
        <p className="mbs-4 text-sm text-slate" role="status">
          {CONVERSATION_FULL}
        </p>
      )}

      {partialReason === "length" && (
        <p className="mbs-4 text-sm text-slate" role="status">
          This answer reached the length limit and may be cut off. Ask a narrower follow-up for the
          rest.
        </p>
      )}
    </div>
  );
}

function Recovery({ onRetry, children }: RecoveryProps) {
  return (
    <div className="mbs-4 text-17px text-danger" role="alert">
      {children}{" "}
      <button type="button" onClick={onRetry} className="font-semibold underline">
        Try again
      </button>
      {" or "}
      <a href="/resume" target="_blank" rel="noopener noreferrer" className="underline">
        read the resume
      </a>
    </div>
  );
}

const textParts = (message: UIMessage) =>
  message.parts.filter((part) => part.type === "text").map((part) => part.text);

const hasText = (message: UIMessage) => textParts(message).some((text) => text.trim());

function Message({ message, isFirst, isStreaming, isPartial }: MessageProps) {
  const texts = textParts(message);

  if (message.role === "user") {
    return (
      <h2
        data-chat-part="Question"
        className={cn(
          "text-xl leading-snug font-semibold tracking-micro wrap-anywhere text-cobalt sm:text-2xl",
          !isFirst && "mbs-10 border-bs pbs-10",
        )}
      >
        {texts.join("")}
      </h2>
    );
  }

  if (message.role !== "assistant" || !hasText(message)) {
    return null;
  }

  return (
    <div
      data-chat-part={isPartial ? "Answer (partial)" : "Answer"}
      className="mbs-4 text-17px leading-relaxed"
    >
      <MessageResponse className={cn(isStreaming && "caret")}>{texts.join("")}</MessageResponse>
    </div>
  );
}

function Thinking() {
  return (
    <div className="mbs-4 flex items-center gap-3 text-17px" role="status" aria-live="polite">
      <span className="resume-sheet" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </span>
      <span className="thinking-label">Reading the resume</span>
    </div>
  );
}
