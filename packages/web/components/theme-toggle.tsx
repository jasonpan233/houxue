"use client";

import { useState } from "react";
import { useMount } from "ahooks";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Switch } from "@/components/ui/switch";

export function ThemeToggle() {
  const [mounted, setMounted] = useState(false);
  const { resolvedTheme, setTheme } = useTheme();

  useMount(() => {
    setMounted(true);
  });

  if (!mounted) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      <Sun className="h-4 w-4 text-muted-foreground" />
      <Switch
        checked={resolvedTheme === "dark"}
        onCheckedChange={(checked) => {
          setTheme(checked ? "dark" : "light");
        }}
        aria-label="切换深色模式"
      />
      <Moon className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}
