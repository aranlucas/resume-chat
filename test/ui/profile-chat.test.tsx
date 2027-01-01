import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { ProfileChat } from "@/app/profile-chat";
import type { Profile } from "@/lib/profile";

const profile: Profile = {
  name: "Fictional Candidate",
  location: "Example City",
  links: [{ label: "Example", href: "https://example.com" }],
  roles: [],
};

const employed: Profile = {
  ...profile,
  roles: [
    {
      years: "2020–now",
      company: "Example Company",
      role: "Engineer",
      note: "",
      question: "What was built at Example Company?",
    },
  ],
};

type WireEvent = {
  type: string;
  id?: string;
  delta?: string;
  messageId?: string;
  finishReason?: string;
};

// Fixed AI SDK UI-message wire events, as /api/chat streams them.
const encodeEvents = (events: WireEvent[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

const headers = { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" };

function stream(events: WireEvent[]) {
  return new Response(
    encodeEvents([{ type: "start", messageId: crypto.randomUUID() }, ...events]) +
      "data: [DONE]\n\n",
    { headers },
  );
}

const text = (value: string) => [
  { type: "text-start", id: "text" },
  { type: "text-delta", id: "text", delta: value },
  { type: "text-end", id: "text" },
];

const answer = (value: string, finishReason = "stop") =>
  stream([...text(value), { type: "finish", finishReason }]);

const History = z.object({ messages: z.array(z.object({ role: z.string() })) });

function sentRoles([, init]: Parameters<typeof fetch>) {
  return History.parse(JSON.parse(z.string().parse(init?.body))).messages.map(
    (message) => message.role,
  );
}

function ask(question: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Your question" }), {
    target: { value: question },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
}

// The chat loads this on the first question; loading it once here keeps that out of findBy waits.
beforeAll(async () => {
  await import("@/components/message-response");
});

beforeEach(() => {
  // use-stick-to-bottom observes the transcript's size; jsdom has no layout.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("reasoning that used the whole token budget can be retried without duplicating the question", async () => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      stream([
        { type: "reasoning-start", id: "reasoning" },
        { type: "reasoning-delta", id: "reasoning", delta: "Checking the resume." },
        { type: "reasoning-end", id: "reasoning" },
        { type: "finish", finishReason: "length" },
      ]),
    )
    .mockResolvedValueOnce(answer("Recovered answer."));

  render(<ProfileChat profile={profile} />);
  ask("What are his skills?");

  const notice = await screen.findByRole("alert");
  expect(notice.textContent).toMatch(/No answer came through/);

  fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));

  expect(await screen.findByText("Recovered answer.")).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getAllByText("What are his skills?")).toHaveLength(1);
  expect(sentRoles(upstream.mock.calls[1])).toEqual(["user"]);
});

test.each(["keyboard", "tap"])(
  "retry by %s preserves the draft and manages focus",
  async (mode) => {
    const retry = Promise.withResolvers<Response>();
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(stream([{ type: "finish", finishReason: "stop" }]))
      .mockReturnValueOnce(retry.promise)
      .mockRejectedValue(new Error("Unexpected chat request"));

    render(<ProfileChat profile={profile} />);
    ask("Which projects?");
    const button = await screen.findByRole("button", { name: "Try again" });
    const box = screen.getByRole("textbox", { name: "Your question" });
    fireEvent.change(box, { target: { value: "A follow-up draft" } });
    box.blur();

    if (mode === "keyboard") {
      button.focus();
    }

    fireEvent.click(button);

    expect(screen.getByRole("button", { name: "Stop" })).toBeDefined();
    expect(document.activeElement === box).toBe(mode === "keyboard");
    expect(box).toHaveProperty("value", "A follow-up draft");

    retry.resolve(answer("Recovered project."));
    expect(await screen.findByText("Recovered project.")).toBeDefined();
  },
);

test("an answer stopped at the length limit says it may be cut off", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(answer("He led the grocery agent and", "length"))
    .mockResolvedValueOnce(answer("He also moved a console to React."));

  render(<ProfileChat profile={profile} />);
  ask("What did Lucas build?");

  expect(await screen.findByText("He led the grocery agent and")).toBeDefined();
  expect(await screen.findByText(/length limit/)).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();

  ask("What else?");

  expect(await screen.findByText("He also moved a console to React.")).toBeDefined();
  // The Ask button returns once the response has finished.
  expect(await screen.findByRole("button", { name: "Ask" })).toBeDefined();
  await waitFor(() => {
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/length limit/)).toBeNull();
  });
});

test.each([
  {
    cause: "the provider withheld the rest",
    finish: [{ type: "finish", finishReason: "content-filter" }],
  },
  { cause: "the response ended early", finish: [] },
])("an answer cut short because $cause says so and can be retried", async ({ finish }) => {
  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(stream([...text("He led the grocery agent and"), ...finish]))
    .mockResolvedValueOnce(answer("He led the grocery agent to launch."));

  render(<ProfileChat profile={profile} />);
  ask("What did Lucas build?");

  const notice = await screen.findByRole("alert");
  expect(notice.textContent).toMatch(/may be incomplete/);
  expect(screen.getByText("He led the grocery agent and")).toBeDefined();

  fireEvent.click(within(notice).getByRole("button", { name: "Try again" }));

  expect(await screen.findByText("He led the grocery agent to launch.")).toBeDefined();
  expect(await screen.findByRole("button", { name: "Ask" })).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText("He led the grocery agent and")).toBeNull();
  expect(sentRoles(upstream.mock.calls[1])).toEqual(["user"]);
});

test("stopping allows an immediate follow-up without late text from the first answer", async () => {
  // Keep delivering bytes after abort to simulate a response already in flight.
  const first = new TransformStream<Uint8Array, Uint8Array>();
  const writer = first.writable.getWriter();

  const write = (events: WireEvent[]) =>
    writer.write(new TextEncoder().encode(encodeEvents(events)));

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(new Response(first.readable, { headers }))
    .mockResolvedValueOnce(answer("Second answer."));

  render(<ProfileChat profile={profile} />);
  ask("First question?");
  const download = await screen.findByRole("button", { name: "Download chat" });
  expect(download).toHaveProperty("disabled", true);
  await write([
    { type: "start", messageId: "first" },
    { type: "text-start", id: "text" },
    { type: "text-delta", id: "text", delta: "Partial answer." },
  ]);
  expect(await screen.findByText("Partial answer.")).toBeDefined();
  expect(download).toHaveProperty("disabled", true);

  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(upstream.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(download).toHaveProperty("disabled", false);
  // The visitor chose to stop, so the page does not report a problem.
  expect(screen.queryByRole("alert")).toBeNull();
  ask("Second question?");
  await write([
    { type: "text-delta", id: "text", delta: " Late text." },
    { type: "text-end", id: "text" },
    { type: "finish", finishReason: "stop" },
  ]);
  await writer.close();

  expect(await screen.findByText("Second answer.")).toBeDefined();
  expect(screen.getByText("Partial answer.")).toBeDefined();
  expect(screen.queryByText(/Late text/)).toBeNull();
  expect(sentRoles(upstream.mock.calls[1])).toEqual(["user", "assistant", "user"]);
});

test("stopping before the first token lets a retry keep the question and ignore the late answer", async () => {
  const original = Promise.withResolvers<Response>();
  const retry = Promise.withResolvers<Response>();

  const upstream = vi
    .spyOn(globalThis, "fetch")
    .mockReturnValueOnce(original.promise)
    .mockReturnValueOnce(retry.promise)
    .mockRejectedValue(new Error("Unexpected chat request"));

  render(<ProfileChat profile={profile} />);
  ask("Which tools?");

  fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
  expect(upstream.mock.calls[0][1]?.signal?.aborted).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await waitFor(() => expect(upstream).toHaveBeenCalledTimes(2));
  expect(sentRoles(upstream.mock.calls[1])).toEqual(["user"]);
  expect(screen.getByRole("button", { name: "Stop" })).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();

  retry.resolve(answer("Retry answer."));
  expect(await screen.findByText("Retry answer.")).toBeDefined();
  expect(await screen.findByRole("button", { name: "Ask" })).toBeDefined();

  // The original transport ignores abort and finishes after the retry.
  await act(() => {
    original.resolve(answer("Late answer."));

    return original.promise;
  });

  expect(screen.getAllByText("Which tools?")).toHaveLength(1);
  expect(screen.getByText("Retry answer.")).toBeDefined();
  expect(screen.queryByText("Late answer.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

// The route accepts 24 messages and 1,000-character questions.
test("a full conversation takes no new questions and points to a new conversation", async () => {
  let turn = 0;

  const upstream = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
    turn += 1;

    return Promise.resolve(answer(`Answer ${turn}.`));
  });

  render(<ProfileChat profile={employed} />);
  expect(screen.getByRole("textbox", { name: "Your question" })).toHaveProperty("maxLength", 1000);

  for (let question = 1; question <= 12; question += 1) {
    ask(`Question ${question}?`);
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each question waits for the previous answer.
    expect(await screen.findByText(`Answer ${question}.`)).toBeDefined();
    // oxlint-disable-next-line eslint/no-await-in-loop -- Asking again needs the finished state.
    expect(await screen.findByRole("button", { name: "Ask" })).toBeDefined();
  }

  expect(screen.getByRole("status").textContent).toMatch(/conversation is full/);

  for (const row of screen.getAllByRole("button", { name: /Example Company/ })) {
    expect(row).toHaveProperty("disabled", true);
  }

  const textbox = screen.getByRole("textbox", { name: "Your question" });
  fireEvent.change(textbox, { target: { value: "A thirteenth question?" } });
  expect(screen.getByRole("button", { name: "Ask" })).toHaveProperty("disabled", true);
  // Enter submits without the button.
  fireEvent.keyDown(textbox, { key: "Enter" });
  expect(screen.queryByRole("heading", { name: "A thirteenth question?" })).toBeNull();
  expect(textbox).toHaveProperty("value", "A thirteenth question?");

  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  ask("A fresh question?");

  expect(await screen.findByText("Answer 13.")).toBeDefined();
  expect(sentRoles(upstream.mock.calls[12])).toEqual(["user"]);
});

test.each([
  {
    moment: "before",
    lose: () => Promise.reject(new TypeError("Failed to fetch")),
  },
  {
    moment: "during",
    lose: () =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError("network error"));
            },
          }),
          { headers },
        ),
      ),
  },
])(
  "a connection lost $moment the answer is explained in the page's words, not the browser's",
  async ({ lose }) => {
    vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(lose)
      .mockResolvedValueOnce(answer("Recovered answer."));

    render(<ProfileChat profile={profile} />);
    ask("What are his skills?");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "The answer didn't come through.",
    );
    expect(screen.queryByText(/Failed to fetch|network error/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered answer.")).toBeDefined();
  },
);

test("the question box has the focus after Ask is pressed", () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(answer("Fixture answer."));

  render(<ProfileChat profile={profile} />);
  screen.getByRole("textbox", { name: "Your question" }).blur();
  ask("What are his skills?");

  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Your question" }));
});

test.each([
  { button: /strong hire/, place: "a suggested question" },
  { button: /Example Company/, place: "an experience row" },
])("$place pressed with the keyboard moves the focus to the question box", ({ button }) => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(answer("Fixture answer."));

  render(<ProfileChat profile={employed} />);
  const [pressed] = screen.getAllByRole("button", { name: button });
  pressed.focus();
  fireEvent.click(pressed);

  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Your question" }));
});

test("a tapped suggested question leaves the question box alone, so no phone keyboard opens", () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(answer("Fixture answer."));

  render(<ProfileChat profile={employed} />);
  // Without a focus() first, as after a tap that shows no focus ring.
  fireEvent.click(screen.getByRole("button", { name: /strong hire/ }));

  expect(document.activeElement).not.toBe(screen.getByRole("textbox", { name: "Your question" }));
});

test("asking from an experience row keeps the question being typed", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(answer("He built a parser."));

  render(<ProfileChat profile={employed} />);
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your question" });
  fireEvent.change(box, { target: { value: "Half a question" } });
  fireEvent.click(screen.getAllByRole("button", { name: /Example Company/ })[0]);

  await screen.findByText("He built a parser.");
  expect(box.value).toBe("Half a question");
});
