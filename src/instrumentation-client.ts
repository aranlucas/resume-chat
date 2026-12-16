import { initBotId } from "botid/client/core";
import { botProtection } from "@/lib/bot-protection";

if (botProtection.enabled) {
  initBotId({ protect: botProtection.routes });
}
