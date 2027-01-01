// Preloaded into `next start` by the verify skill (.agents/skills/verify). Playwright and e2e-web
// can only fake the browser's requests, and the chat handler has ZeroRouter's address built in, so
// no flag or setting can answer the server's own model calls or refuse everything else it sends.
//
// VERIFY_RESUME holds resume.json and resume.md, read on every request. VERIFY_LOG gets one JSON
// line per event: `armed` when this file loads, `resume`, `model`, `stopped`, and `outside` for a
// connection that would have left the machine, which is refused.
import { appendFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { z } from "zod";

const { VERIFY_LOG, VERIFY_RESUME } = z
  .object({ VERIFY_LOG: z.string().min(1), VERIFY_RESUME: z.string().min(1) })
  .parse(process.env);

const MODEL_URL = "https://router.lucasarango.space/v1/chat/completions";

/** Not a real host: if this file is not loaded, the resume cannot come from the real API. */
const RESUME_ORIGIN = "http://resume.invalid";

const ModelBody = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.json() })).min(1),
});

/** Socket.connect takes (options), (path), (port, host), or Node's own [normalized arguments]. */
const Destination = z.union([
  z.object({ path: z.string().min(1) }).transform(() => null),
  z
    .object({ host: z.string().default("localhost"), port: z.coerce.number() })
    .transform(({ host, port }) => ({ host, port })),
]);

const ConnectArguments = z.union([
  z.tuple([z.tuple([Destination], z.unknown())]).transform(([[destination]]) => destination),
  z.tuple([Destination], z.unknown()).transform(([destination]) => destination),
  z
    .tuple([z.coerce.number(), z.string()], z.unknown())
    .transform(([port, host]) => ({ host, port })),
  z.tuple([z.coerce.number()], z.unknown()).transform(([port]) => ({ host: "localhost", port })),
  z.tuple([z.string()], z.unknown()).transform(() => null),
]);

type Json = z.infer<ReturnType<typeof z.json>>;

type Delta = { content?: string };

function record(event: string, details: Record<string, Json> = {}) {
  appendFileSync(VERIFY_LOG, `${JSON.stringify({ event, pid: process.pid, ...details })}\n`);
}

const isLocal = (host: string) => /^(localhost|.+\.localhost|127(\.\d+){3}|::1)$/.test(host);

// Every client in the process ends up here: fetch, node:http, TLS and database drivers.
// oxlint-disable-next-line typescript/unbound-method -- The proxy passes on the socket as `this`.
Socket.prototype.connect = new Proxy(Socket.prototype.connect, {
  apply(connect, socket: Socket, args: Parameters<Socket["connect"]>) {
    const destination = ConnectArguments.parse(args);

    if (destination === null || isLocal(destination.host)) {
      return connect.apply(socket, args);
    }

    const to = `${destination.host}:${destination.port}`;
    record("outside", { to });
    process.nextTick(() => socket.destroy(new Error(`verify refused a connection to ${to}`)));

    return socket;
  },
});

const sse = (delta: Delta, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: "verify",
    object: "chat.completion.chunk",
    created: 1,
    model: "verify",
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

/** The last question picks the answer: FAIL, EMPTY (until it is retried), LONG, CUT, SLOW, PICTURE, or a normal one. */
async function* answer(question: string, isRetry: boolean, signal: AbortSignal) {
  if (question.includes("SLOW")) {
    for (let word = 1; word <= 600; word += 1) {
      if (signal.aborted) {
        record("stopped", { word });

        return;
      }

      yield sse({ content: `word${word} ` });
      // oxlint-disable-next-line eslint/no-await-in-loop -- A slow answer is the point.
      await pause(100);
    }
  } else if (!question.includes("EMPTY") || isRetry) {
    if (question.includes("PICTURE")) {
      yield sse({ content: "![first picture](http://pictures.invalid/1.png) " });
      yield sse({ content: '<img src="http://pictures.invalid/2.png" alt="second picture"> ' });
    }

    yield sse({ content: "He knows **pangolin**. " });
    yield sse({ content: "See [GitHub](https://github.com/example)." });
  }

  if (question.includes("CUT")) {
    yield sse({}, "content_filter");
  } else {
    yield sse({}, question.includes("LONG") ? "length" : "stop");
  }

  yield "data: [DONE]\n\n";
}

async function model(request: Request) {
  const { messages } = ModelBody.parse(await request.json());
  const question = JSON.stringify(messages.at(-1)?.content);
  const isRetry = request.headers.get("x-zerorouter-cache-clear") === "true";
  record("model", { isRetry, messages });

  if (question.includes("FAIL")) {
    return Response.json({ error: { message: "secret provider detail" } }, { status: 400 });
  }

  const chunks = answer(question, isRetry, request.signal);

  const body = new ReadableStream<string>({
    async pull(controller) {
      const { done, value } = await chunks.next();

      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
  });

  return new Response(body.pipeThrough(new TextEncoderStream()), {
    headers: { "content-type": "text/event-stream" },
  });
}

async function resume(file: string) {
  record("resume", { file });

  try {
    return new Response(await readFile(join(VERIFY_RESUME, file)));
  } catch {
    return new Response("The verify run has no such resume file.", { status: 503 });
  }
}

const realFetch = globalThis.fetch;

// Next.js wraps this fetch with its cache, so caching and revalidation stay real.
globalThis.fetch = (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);

  if (request.url === MODEL_URL) {
    return model(request);
  }

  return url.origin === RESUME_ORIGIN ? resume(url.pathname.slice(1)) : realFetch(input, init);
};

record("armed");
