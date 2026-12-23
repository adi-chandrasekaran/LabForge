import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export default function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const light = theme === "light";

  return <button
    type="button"
    aria-label={light ? "Switch to dark mode" : "Switch to light mode"}
    title={light ? "Switch to dark mode" : "Switch to light mode"}
    aria-pressed={light}
    onClick={() => setTheme(light ? "dark" : "light")}
    className="flex w-full items-center justify-center gap-2 rounded-sm border border-border bg-secondary px-2 py-2 text-[14px] text-foreground transition-colors hover:bg-primary/20 md:justify-start"
  >
    {light ? <Moon className="h-4 w-4 shrink-0" /> : <Sun className="h-4 w-4 shrink-0" />}
    <span className="hidden md:inline">{light ? "DARK MODE" : "LIGHT MODE"}</span>
  </button>;
}
