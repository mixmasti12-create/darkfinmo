import { useEffect, useState } from "react";

type Theme = "light" | "dark";

function currentTheme(): Theme {
  return document.body.classList.contains("light") ? "light" : "dark";
}

export function ThemeToggleLabel() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => {
    const onThemeChanged = (event: Event) => {
      const nextTheme = (event as CustomEvent<unknown>).detail;
      if (nextTheme === "light" || nextTheme === "dark") setTheme(nextTheme);
    };

    document.addEventListener("darkfinmo:theme-changed", onThemeChanged);
    return () => document.removeEventListener("darkfinmo:theme-changed", onThemeChanged);
  }, []);

  return <>{theme === "dark" ? "☼" : "☾"}</>;
}
