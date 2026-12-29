import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";
import "./design-system.css";
import "./auth.css";
import "./execution.css";

export const metadata: Metadata = {
  title: {
    default: "Atlas | Live Markets",
    template: "%s | Atlas"
  },
  description:
    "An AI-native quantitative trading platform with live spot market data, portfolio intelligence and autonomous research."
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AppShell>{children}</AppShell>
        </ThemeProvider>
      </body>
    </html>
  );
}
