"use client";

import { cn } from "cn";
import { TypesetResponse } from "@/components/typeset-response";
import type { ComponentProps } from "react";

export function MessageResponse({ className, ...props }: ComponentProps<typeof TypesetResponse>) {
  return <TypesetResponse className={cn("typeset-chat-prose", className)} {...props} />;
}
