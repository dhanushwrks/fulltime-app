import { useEffect, useState } from "react"

const THEME_KEY = "fulltime-theme"

export type ThemeName = "dark" | "light"

function storedTheme(): ThemeName {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark"
  } catch {
    return "dark"
  }
}

export function useTheme() {
  const [theme, setTheme] = useState<ThemeName>(storedTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#e4efe4" : "#10241b")
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Private mode can block storage. The choice still applies for this visit.
    }
  }, [theme])

  return {
    theme,
    toggle() {
      setTheme((current) => (current === "light" ? "dark" : "light"))
    },
  }
}
