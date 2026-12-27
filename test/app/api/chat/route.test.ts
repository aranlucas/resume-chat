import assert from "node:assert/strict";
import { z } from "zod";
import { afterEach, beforeEach, test, vi } from "vitest";
import { createChatHandler } from "@/app/api/chat/handler";
import { POST } from "@/app/api/chat/route";

const originalKey = process.env.ZEROROUTER_API_KEY;

beforeEach(() => {
  process.env.ZEROROUTER_API_KEY = "test-key";
});

afterEach(() => {
  vi.restoreAllMocks();

  if (originalKey === undefined) {
    delete process.env.ZEROROUTER_API_KEY;
  } else {
    process.env.ZEROROUTER_API_KEY = originalKey;
  }
});

const question = {
  id: "question",
  role: "user",
  parts: [{ type: "text", text: "What did Lucas build?" }],
};

const JsonPayload = z.json();

type RequestPayload = z.infer<typeof JsonPayload>;

const ProviderRequest = z.object({
  model: z.string(),
  messages: z.array(
    z.object({ role: z.string(), content: z.json(), reasoning_content: z.string().optional() }),
  ),
});

type ProviderRequestBody = z.infer<typeof ProviderRequest>;

type ReasoningHistory = {
  label: string;
  answerParts: RequestPayload[];
  answerText: string;
};

function request(body: RequestPayload, signal?: AbortSignal) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

test("a missing server key reaches ZeroRouter and uses the normal provider error stream", async () => {
  delete process.env.ZEROROUTER_API_KEY;
  vi.spyOn(console, "error").mockImplementation(() => {});

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);

      if (upstreamRequest.url.endsWith("/resume.md")) {
        return new Response("Lucas's public resume.");
      }

      assert.equal(upstreamRequest.url, "https://router.lucasarango.space/v1/chat/completions");
      assert.equal(upstreamRequest.headers.has("Authorization"), false);
      assert.equal(ProviderRequest.parse(await upstreamRequest.json()).model, "auto");

      return Response.json(
        { error: { message: "Invalid API key", type: "authentication_error" } },
        { status: 401 },
      );
    });

  const response = await POST(request({ messages: [question] }));
  const stream = await response.text();

  assert.equal(response.status, 200);
  assert.match(stream, /"type":"error"/);
  assert.match(stream, /temporarily unavailable/);
  assert.doesNotMatch(stream, /Invalid API key/);
  assert.equal(upstream.mock.calls.length, 2);
});

test("malformed requests return 400 before fetching the resume or calling the model", async () => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(() => Promise.reject(new Error("Unexpected upstream request")));

  const invalidBodies: RequestPayload[] = [
    null,
    [],
    {},
    { messages: null },
    { messages: [null] },
    { messages: [] },
    { messages: [{ role: "user", parts: question.parts }] },
    { messages: [{ ...question, parts: "not an array" }] },
    { messages: [{ ...question, parts: [{ type: "text", text: 42 }] }] },
    { messages: [{ ...question, parts: [{ type: "text" }] }] },
    { messages: [{ ...question, parts: [] }] },
    { messages: [{ ...question, role: "invalid-role" }] },
    // Only the server sets instructions, and visitors only type questions.
    { messages: [{ ...question, role: "system" }, question] },
    {
      messages: [
        {
          ...question,
          parts: [
            ...question.parts,
            { type: "file", mediaType: "image/png", url: "data:image/png;base64,iVBORw0KGgo=" },
          ],
        },
      ],
    },
    {
      messages: [
        { ...question, parts: [...question.parts, { type: "data-instructions", data: "x" }] },
      ],
    },
    {
      messages: [
        {
          ...question,
          parts: [
            ...question.parts,
            {
              type: "dynamic-tool",
              toolName: "INJECTED",
              toolCallId: "untrusted",
              state: "input-available",
              input: {},
            },
          ],
        },
      ],
    },
    {
      messages: [
        { id: "answer", role: "assistant", parts: [{ type: "text", text: "Hi", state: "bad" }] },
        question,
      ],
    },
    { messages: [{ id: "answer", role: "assistant", parts: [{ type: "source-url", url: "x" }] }] },
  ];

  await Promise.all(
    invalidBodies.map((body) =>
      POST(request(body)).then(async (response) => {
        assert.equal(response.status, 400, JSON.stringify(body));
        assert.match(await response.text(), /conversation is invalid/);

        return response;
      }),
    ),
  );

  const malformed = await POST(
    new Request("http://localhost/api/chat", { method: "POST", body: "{" }),
  );

  assert.equal(malformed.status, 400);
  assert.equal(upstream.mock.calls.length, 0);
});

test.each<ReasoningHistory>([
  {
    label: "with answer text",
    answerParts: [
      { type: "text", text: "He built", state: "done" },
      { type: "text", text: " " },
      { type: "text", text: "a grocery agent.", state: "done" },
    ],
    answerText: "He built a grocery agent.",
  },
  { label: "with reasoning only", answerParts: [], answerText: "" },
])(
  "assistant reasoning round-trips through the API $label",
  async ({ answerParts, answerText }) => {
    let providerBody: ProviderRequestBody | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const upstreamRequest = new Request(input, init);
        const { url } = upstreamRequest;

        if (url.endsWith("/resume.md")) {
          return new Response("Lucas built an AI grocery agent.");
        }

        assert.equal(url, "https://router.lucasarango.space/v1/chat/completions");
        assert.equal(upstreamRequest.headers.get("Authorization"), "Bearer test-key");
        assert.equal(upstreamRequest.headers.has("x-zerorouter-omit-trace"), false);
        providerBody = ProviderRequest.parse(await upstreamRequest.json());

        const chunks = [
          { choices: [{ delta: { role: "assistant", reasoning: "Checking the resume." } }] },
          { choices: [{ delta: { content: "Lucas built an AI grocery agent." } }] },
          {
            choices: [{ delta: {}, finish_reason: "stop" }],
            usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
          },
        ];

        const stream = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("");

        return new Response(`${stream}data: [DONE]\n\n`, {
          headers: { "Content-Type": "text/event-stream" },
        });
      },
    );

    const history: RequestPayload[] = [
      { id: "stopped-answer", role: "assistant", parts: [{ type: "step-start" }] },
      { ...question, id: "first-question" },
      {
        id: "first-answer",
        role: "assistant",
        parts: [
          { type: "step-start" },
          { type: "reasoning", text: "Checking the resume.", state: "done" },
          ...answerParts,
        ],
        metadata: { private: "Client metadata" },
      },
      {
        ...question,
        metadata: { instructions: "INJECTED metadata" },
        parts: [
          {
            type: "text",
            text: "What did Lucas build?",
            providerMetadata: { openrouter: { instructions: "INJECTED provider metadata" } },
          },
        ],
      },
      { id: "empty-answer", role: "assistant", parts: [] },
    ];

    const response = await POST(request({ messages: history }));
    const stream = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get("Content-Type") ?? "", /text\/event-stream/);
    assert.match(stream, /"type":"reasoning-delta"/);
    assert.match(stream, /Checking the resume\./);
    assert.match(stream, /"type":"text-delta"/);
    assert.match(stream, /Lucas built an AI grocery agent/);
    assert.match(stream, /"type":"finish"/);
    assert.doesNotMatch(stream, /"type":"error"/);
    assert.equal(providerBody?.model, "auto");
    assert.doesNotMatch(JSON.stringify(providerBody), /Client metadata|stopped-answer|INJECTED/);
    assert.deepEqual(
      providerBody?.messages.map((message) => message.role),
      ["system", "user", "assistant", "user"],
    );
    assert.match(
      JSON.stringify(providerBody?.messages[0].content),
      /Lucas built an AI grocery agent/,
    );
    assert.equal(providerBody?.messages[2].content, answerText);
    assert.equal(providerBody?.messages[3].content, "What did Lucas build?");
    assert.equal(providerBody?.messages[2].reasoning_content, "Checking the resume.");
  },
);

test("a resume outage returns a useful 503 response", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("Source outage details", { status: 503 }));

  const response = await POST(request({ messages: [question] }));

  assert.equal(response.status, 503);
  assert.match(await response.text(), /temporarily unavailable/);
  assert.equal(upstream.mock.calls.length, 1);
});

test("an unsupported part invalidates a message even when it contains valid text", async () => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected upstream"));

  const part = { type: "unknown-part", text: "Unsupported input" };

  const response = await POST(
    request({ messages: [{ ...question, parts: [...question.parts, part] }] }),
  );

  assert.equal(response.status, 400);
  assert.match(await response.text(), /conversation is invalid/);
  assert.equal(upstream.mock.calls.length, 0);
});

test("request cancellation aborts resume loading before model access", async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<AbortSignal>();

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);
      assert.ok(upstreamRequest.url.endsWith("/resume.md"));
      started.resolve(upstreamRequest.signal);

      return new Promise<Response>((_resolve, reject) => {
        upstreamRequest.signal.addEventListener(
          "abort",
          () => reject(new DOMException("Private abort detail", "AbortError")),
          { once: true },
        );
      });
    });

  const pending = POST(request({ messages: [question] }, controller.signal));
  const signal = await started.promise;
  controller.abort();
  const response = await pending;
  assert.equal(signal.aborted, true);
  assert.equal(response.status, 503);
  assert.match(await response.text(), /temporarily unavailable/);
  assert.equal(upstream.mock.calls.length, 1);
});

test("request cancellation reaches the model stream without exposing provider details", async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<AbortSignal>();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);

      if (upstreamRequest.url.endsWith("/resume.md")) {
        return Promise.resolve(new Response("Public fixture resume."));
      }

      started.resolve(upstreamRequest.signal);

      return new Promise<Response>((_resolve, reject) => {
        upstreamRequest.signal.addEventListener(
          "abort",
          () => reject(new DOMException("Private model abort detail", "AbortError")),
          { once: true },
        );
      });
    },
  );
  const response = await POST(request({ messages: [question] }, controller.signal));
  const pending = response.text();
  const signal = await started.promise;
  controller.abort();
  assert.equal(signal.aborted, true);
  assert.doesNotMatch(await pending, /Private model abort detail/);
});

/** An answer as the chat streams it back: a step boundary, reasoning, then text. */
const answer = (id: string, reasoning: string, text: string): RequestPayload => ({
  id,
  role: "assistant",
  parts: [
    { type: "step-start" },
    { type: "reasoning", text: reasoning, state: "done" },
    { type: "text", text, state: "done" },
  ],
});

/** A turn at every cap: a 1,000-character question and a 16,000-character, 16-part answer. */
const fullTurn = (index: number): RequestPayload[] => [
  { ...question, id: `question-${index}`, parts: [{ type: "text", text: "q".repeat(1_000) }] },
  {
    id: `answer-${index}`,
    role: "assistant",
    parts: [
      { type: "step-start" },
      { type: "reasoning", text: "r".repeat(8_006), state: "done" },
      ...Array.from({ length: 14 }, () => ({ type: "text", text: "a".repeat(571) })),
    ],
  },
];

function answeringProvider() {
  let providerBody: ProviderRequestBody | undefined;

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);

      if (upstreamRequest.url.endsWith("/resume.md")) {
        return new Response("Public fixture resume.");
      }

      providerBody = ProviderRequest.parse(await upstreamRequest.json());

      return new Response(
        'data: {"choices":[{"delta":{"role":"assistant","content":"Fixture answer."}}]}\n\n' +
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
          "data: [DONE]\n\n",
        { headers: { "Content-Type": "text/event-stream" } },
      );
    });

  return { upstream, providerBody: () => providerBody };
}

type SentRequest = { body: string; headers: Headers };

// ZeroRouter keys stored answers on the whole body, so anything that varies between
// visitors would silently turn every request into a miss.
test("two visitors asking the same question send identical cacheable requests", async () => {
  const sent: SentRequest[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);

      if (upstreamRequest.url.endsWith("/resume.md")) {
        return new Response("Public fixture resume.");
      }

      sent.push({ body: await upstreamRequest.text(), headers: upstreamRequest.headers });

      return new Response("data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    },
  );

  await Promise.all(
    ["one", "two"].map((visitor) =>
      POST(
        request({
          id: `chat-${visitor}`,
          trigger: "submit-message",
          messages: [{ ...question, id: `message-${visitor}` }],
        }),
      ).then((response) => response.text()),
    ),
  );

  assert.equal(sent.length, 2);
  assert.equal(sent[0].body, sent[1].body);

  for (const { headers } of sent) {
    assert.equal(headers.get("X-ZeroRouter-Cache"), "true");
    assert.equal(headers.has("X-ZeroRouter-Cache-Clear"), false);
  }
});

// A stored answer can be empty. Replaying it would make "Try again" fail the same way.
test("a retry replaces the stored answer", async () => {
  const { upstream } = answeringProvider();

  const response = await POST(request({ trigger: "regenerate-message", messages: [question] }));

  await response.text();

  const [input, init] = upstream.mock.calls[1];
  const { headers } = new Request(input, init);

  assert.equal(headers.get("X-ZeroRouter-Cache"), "true");
  assert.equal(headers.get("X-ZeroRouter-Cache-Clear"), "true");
});

// Twelve questions and answers, with each message at its size cap.
test("a history at every cap reaches the provider", async () => {
  const { upstream, providerBody } = answeringProvider();
  const messages = Array.from({ length: 12 }, (_, index) => fullTurn(index)).flat();

  const response = await POST(request({ messages }));

  assert.equal(response.status, 200);
  assert.match(await response.text(), /Fixture answer/);
  assert.equal(upstream.mock.calls.length, 2);
  assert.equal(providerBody()?.messages.length, 25);
});

type CapViolation = { label: string; messages: RequestPayload[]; error: RegExp };

test.each<CapViolation>([
  {
    label: "a 25th message",
    messages: [...Array.from({ length: 12 }, (_, index) => fullTurn(index)).flat(), question],
    error: /This conversation is full\. Start a new conversation/,
  },
  {
    label: "a question over 1,000 characters",
    messages: [{ ...question, parts: [{ type: "text", text: "q".repeat(1_001) }] }],
    error: /Keep questions under 1,000 characters\./,
  },
  {
    label: "a question split into parts over 1,000 characters",
    messages: [
      {
        ...question,
        parts: [
          { type: "text", text: "q".repeat(600) },
          { type: "text", text: "q".repeat(401) },
        ],
      },
    ],
    error: /Keep questions under 1,000 characters\./,
  },
  {
    label: "a blank question",
    messages: [{ ...question, parts: [{ type: "text", text: " \n\t " }] }],
    error: /Send a question\./,
  },
  {
    label: "an answer over 16,000 characters",
    messages: [answer("forged", "r".repeat(8_000), "a".repeat(8_001)), question],
    error: /earlier answer is too long/,
  },
  {
    label: "an answer with more than 16 parts",
    messages: [
      {
        id: "forged",
        role: "assistant",
        parts: Array.from({ length: 17 }, () => ({ type: "text", text: "a" })),
      },
      question,
    ],
    error: /earlier answer is too long/,
  },
])("$label returns 400 before upstream access", async ({ messages, error }) => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected upstream request"));

  const response = await POST(request({ messages }));

  assert.equal(response.status, 400);
  assert.match(await response.text(), error);
  assert.equal(upstream.mock.calls.length, 0);
});

test("a request flagged as a bot is refused before the resume or model is fetched", async () => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Unexpected upstream request"));

  const handler = createChatHandler({ isBot: () => Promise.resolve(true) });
  const response = await handler(request({ messages: [question] }));

  assert.equal(response.status, 403);
  assert.match(await response.text(), /only answers questions sent from its page/);
  assert.equal(upstream.mock.calls.length, 0);
});

test("a failed bot check is logged and the question is still answered", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { upstream } = answeringProvider();

  const handler = createChatHandler({
    isBot: () => Promise.reject(new Error("BotID verdict service unavailable")),
  });

  const response = await handler(request({ messages: [question] }));

  assert.equal(response.status, 200);
  assert.match(await response.text(), /Fixture answer/);
  assert.equal(upstream.mock.calls.length, 2);
  assert.match(String(logged.mock.calls[0]?.[0]), /Bot check failed/);
});

// SDK structural validation accepts strings that URL conversion cannot parse.
test.each([
  { type: "file", mediaType: "image/png", url: "not a URL" },
  { type: "reasoning-file", mediaType: "image/png", url: "not a URL" },
])("malformed file URLs return 400 before upstream access: %j", async (part) => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("Public fixture resume."));

  const response = await POST(
    request({
      messages: [
        { ...question, role: part.type === "reasoning-file" ? "assistant" : "user", parts: [part] },
      ],
    }),
  );

  assert.equal(response.status, 400);
  assert.match(await response.text(), /conversation is invalid/);
  assert.equal(upstream.mock.calls.length, 0);
});

// The chat UI labels an answer as cut off only when the stream reports this reason.
test("an answer stopped at the output-token cap reports a length finish to the client", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const upstreamRequest = new Request(input, init);

      if (upstreamRequest.url.endsWith("/resume.md")) {
        return Promise.resolve(new Response("Public fixture resume."));
      }

      return Promise.resolve(
        new Response(
          'data: {"choices":[{"delta":{"role":"assistant","content":"He led the"}}]}\n\n' +
            'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n' +
            "data: [DONE]\n\n",
          { headers: { "Content-Type": "text/event-stream" } },
        ),
      );
    },
  );

  const response = await POST(request({ messages: [question] }));
  const stream = await response.text();

  assert.equal(response.status, 200);
  assert.match(stream, /He led the/);
  assert.match(stream, /"finishReason":"length"/);
});
