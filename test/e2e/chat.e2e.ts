import { readFile } from "node:fs/promises";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { z } from "zod";

const History = z.object({ messages: z.array(z.object({ role: z.string() })) });

// Fixed AI SDK wire events isolate UI journeys from paid or unavailable providers.
function answer(text: string, finishReason = "stop") {
  return (
    [
      { type: "start", messageId: `fixture-${text}` },
      { type: "text-start", id: "text" },
      { type: "text-delta", id: "text", delta: text },
      { type: "text-end", id: "text" },
      { type: "finish", finishReason },
    ]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join("") + "data: [DONE]\n\n"
  );
}

const headers = {
  "content-type": "text/event-stream",
  "x-vercel-ai-ui-message-stream": "v1",
};

test("question, follow-up and reset preserve the conversation boundary", async ({
  app,
  browser,
  screen,
}) => {
  let turns = 0;
  await browser.route("**/api/chat", async (route) => {
    const history = History.parse(JSON.parse(route.request.postData ?? "{}"));
    expect(history.messages.map((message) => message.role)).toEqual(
      turns === 1 ? ["user", "assistant", "user"] : ["user"],
    );
    turns += 1;
    await route.fulfill({ headers, body: answer(`Synthetic answer ${turns}.`) });
  });
  await app.open("/");
  const question = `Which skills fit this role? https://example.org/jobs/${"engineering".repeat(30)}`;
  await screen.getByRole("textbox", "Your question").fill(question);
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(screen.getByText("Synthetic answer 1.", { exact: true })).toBeVisible();
  await expect(screen.getByRole("heading", question)).toBeVisible();
  expect(
    await browser.evaluate(() => {
      const heading = document.querySelector('[role="log"] h2');

      return heading !== null && heading.scrollWidth <= heading.clientWidth;
    }),
  ).toBe(true);
  await screen.getByRole("textbox", "Your question").fill("Tell me more.");
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(screen.getByText("Synthetic answer 2.", { exact: true })).toBeVisible();
  await expect(screen.getByText("Synthetic answer 1.", { exact: true })).toBeVisible();
  await screen.getByRole("button", "New conversation").tap();
  await expect(screen.getByText("Synthetic answer 2.", { exact: true })).toHaveCount(0);
  await expect(screen.getByText("Synthetic answer 1.", { exact: true })).toHaveCount(0);
  await screen.getByRole("textbox", "Your question").fill("A fresh question.");
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(screen.getByText("Synthetic answer 3.", { exact: true })).toBeVisible();
  expect(turns).toBe(3);
});

test("Download chat saves just the visible conversation as UTF-8 Markdown on a phone", async ({
  app,
  browser,
  screen,
}) => {
  const replies = [
    answer("Built **café** tools.\n\n![図](https://tracker.invalid/pixel)", "length"),
    answer("東京 🗼"),
    'data: {"type":"start","messageId":"private-id"}\n\n' +
      'data: {"type":"reasoning-start","id":"r"}\n\n' +
      'data: {"type":"reasoning-delta","id":"r","delta":"Hidden reasoning"}\n\n' +
      'data: {"type":"reasoning-end","id":"r"}\n\n' +
      'data: {"type":"finish"}\n\ndata: [DONE]\n\n',
  ];

  await browser.route("**/api/chat", async (route) => {
    await route.fulfill({ headers, body: z.string().parse(replies.shift()) });
  });
  await browser.setViewport({ width: 320, height: 640 });
  await app.open("/");
  const download = screen.getByRole("button", "Download chat");
  const box = screen.getByRole("textbox", "Your question");
  const ask = screen.getByRole("button", "Ask", { exact: true });

  await expect(download).toHaveCount(0);
  await box.fill("¿Qué hizo?\nRésumé, please.");
  await ask.tap();
  await expect(screen.getByText("図")).toBeVisible();
  await box.fill("Where? <img>");
  await ask.tap();
  await expect(screen.getByText("東京 🗼")).toBeVisible();
  await box.fill("More?");
  await ask.tap();
  await expect(browser.locator('[role="log"]').getByRole("alert")).toContainText(
    "No answer came through",
  );
  await box.fill("Unsent draft");
  expect(await browser.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
    true,
  );

  await browser.setNetwork("offline");
  const file = await browser.waitForDownload(() => download.tap());
  expect(file.suggestedFilename).toBe("resume-chat.md");
  expect(await readFile(file.absolutePath, "utf8")).toBe(
    "# Resume Chat\n\n## Question\n\n¿Qué hizo?\nRésumé, please.\n\n" +
      "## Answer (partial)\n\nBuilt café tools.\n\n図\n\n" +
      "## Question\n\nWhere? \\<img>\n\n## Answer\n\n東京 🗼\n\n## Question\n\nMore?\n",
  );
  await screen.getByRole("button", "New conversation").tap();
  await expect(download).toHaveCount(0);
});

test("an unavailable answer can be retried without duplicating the question", async ({
  app,
  browser,
  screen,
}) => {
  let attempts = 0;
  await browser.route("**/api/chat", async (route) => {
    const history = History.parse(JSON.parse(route.request.postData ?? "{}"));
    expect(history.messages.map((message) => message.role)).toEqual(["user"]);
    attempts += 1;
    await route.fulfill(
      attempts === 1
        ? {
            status: 503,
            body: "The assistant is temporarily unavailable. Please try again in a moment.",
          }
        : { headers, body: answer("Recovered answer.") },
    );
  });
  await app.open("/");
  await screen.getByRole("textbox", "Your question").fill("What are his skills?");
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(browser.locator('[role="log"]').getByRole("alert")).toContainText(
    "temporarily unavailable",
  );
  await screen.getByRole("button", "Try again").tap();
  await expect(screen.getByText("Recovered answer.", { exact: true })).toBeVisible();
  await expect(browser.locator('[role="log"]').getByRole("alert")).toHaveCount(0);
  await expect(screen.getByText("What are his skills?", { exact: true })).toHaveCount(1);
  expect(attempts).toBe(2);
});

test("an answer that finishes without text can be retried without duplicating the question", async ({
  app,
  browser,
  screen,
}) => {
  let attempts = 0;
  await browser.route("**/api/chat", async (route) => {
    const history = History.parse(JSON.parse(route.request.postData ?? "{}"));
    expect(history.messages.map((message) => message.role)).toEqual(["user"]);
    attempts += 1;
    await route.fulfill({
      headers,
      body:
        attempts === 1
          ? 'data: {"type":"start"}\n\ndata: {"type":"finish","finishReason":"stop"}\n\ndata: [DONE]\n\n'
          : answer("Recovered answer."),
    });
  });
  await app.open("/");
  await screen.getByRole("textbox", "Your question").fill("What are his skills?");
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(browser.locator('[role="log"]').getByRole("alert")).toContainText(
    "No answer came through",
  );
  await screen.getByRole("button", "Try again").tap();
  await expect(screen.getByText("Recovered answer.", { exact: true })).toBeVisible();
  await expect(browser.locator('[role="log"]').getByRole("alert")).toHaveCount(0);
  await expect(screen.getByText("What are his skills?", { exact: true })).toHaveCount(1);
  expect(attempts).toBe(2);
});

test("the source resume can be read and returns to the chat", async ({ app, screen, browser }) => {
  await app.open("/resume");
  await expect(screen.getByRole("heading", "Fictional Candidate")).toBeVisible();
  await expect(screen.getByText("Built synthetic demonstration systems.")).toBeVisible();
  await screen.getByRole("link", "← Ask Lucas").tap();
  await expect(browser).toHaveURL("/");
  await expect(screen.getByRole("textbox", "Your question")).toBeVisible();
});

test("a link in an answer opens in a new tab and leaves the conversation in place", async ({
  app,
  browser,
  screen,
}) => {
  await browser.route("**/api/chat", async (route) => {
    await route.fulfill({
      headers,
      body: answer("Find him on [GitHub](https://github.com/example)."),
    });
  });
  await app.open("/");
  await screen.getByRole("textbox", "Your question").fill("Where can I find his code?");
  await screen.getByRole("button", "Ask", { exact: true }).tap();
  await expect(screen.getByRole("link", "GitHub")).toBeVisible();
  expect(
    await browser.evaluate(() => {
      const link = document.querySelector('[role="log"] a[href="https://github.com/example"]');

      return [link?.getAttribute("target") ?? "", link?.getAttribute("rel") ?? ""].join(" ");
    }),
  ).toBe("_blank noopener noreferrer");
  await expect(screen.getByText("Where can I find his code?", { exact: true })).toBeVisible();
});
