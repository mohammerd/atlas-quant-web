"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Theme as AstryxTheme } from "@astryxdesign/core/theme";
import { LinkProvider } from "@astryxdesign/core/Link";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";

function AtlasDesignSystem({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  const mode = resolvedTheme === "dark" ? "dark" : resolvedTheme === "light" ? "light" : "system";

  return (
    <AstryxTheme theme={neutralTheme} mode={mode}>
      <LinkProvider component={Link}>{children}</LinkProvider>
    </AstryxTheme>
  );
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      storageKey="atlas-theme"
    >
      <AtlasDesignSystem>{children}</AtlasDesignSystem>
    </NextThemesProvider>
  );
}
