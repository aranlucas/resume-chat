// Shared by instrumentation-client.ts and the chat route, so it stays free of server imports.

/**
 * Vercel BotID (Basic, free on every plan) keeps scripts from calling the chat
 * route without a browser. The browser attaches BotID's challenge to requests
 * for these routes and the route verifies it. Both halves run only on Vercel
 * deployments: local and CI builds have no challenge script to load and no
 * verdict service to ask.
 */
export const botProtection = {
  enabled: Boolean(process.env.NEXT_PUBLIC_VERCEL_ENV),
  routes: [{ path: "/api/chat", method: "POST" }],
};
