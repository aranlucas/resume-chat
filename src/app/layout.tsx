import "./globals.css";
import { TailwindIndicator } from "@/components/tailwind-indicator";
import { Analytics } from "@vercel/analytics/react";
import { Schibsted_Grotesk } from "next/font/google";
import { Providers } from "./providers";
import { type ReactNode } from "react";

const schibsted = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-schibsted" });

type RootLayoutProps = { children: ReactNode };

export const metadata = {
  metadataBase: new URL("https://resume.lucasarango.space/"),
  openGraph: {
    type: "website",
    siteName: "Resume Chat",
    images: [
      {
        url: "/cover.jpg",
        width: 1440,
        height: 576,
        alt: "Seattle and Mount Rainier above a ferry crossing Elliott Bay.",
      },
    ],
  },
  twitter: { card: "summary_large_image" },
  title: "Lucas Arango — Ask about my work",
  description:
    "Ask about Lucas Arango’s engineering experience, projects and skills using his public résumé.",
};

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="en" className={schibsted.variable} suppressHydrationWarning>
      <body className="font-sans antialiased">
        <Providers>
          {children}
          <TailwindIndicator />
        </Providers>
        <Analytics />
      </body>
    </html>
  );
}
