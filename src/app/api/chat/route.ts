import { createChatHandler } from "./handler";
import { botProtection } from "@/lib/bot-protection";
import { checkBotId } from "botid/server";

// Free providers can take longer to start streaming during busy periods.
export const maxDuration = 60;

export const POST = createChatHandler({
  isBot: async () => botProtection.enabled && (await checkBotId()).isBot,
});
