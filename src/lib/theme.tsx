import { createContext, useContext, useEffect, useState, type ReactNode } from "react"

const THEME_KEY = "fulltime-theme"

export type ThemeName = "dark" | "light"

function storedTheme(): ThemeName {
  try {
    return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
}

const ThemeContext = createContext<{ theme: ThemeName; toggle: () => void }>({
  theme: "light",
  toggle() {},
})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeName>(storedTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#0f6b45" : "#10241b")
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // Private mode can block storage. The choice still applies for this visit.
    }
  }, [theme])

  return (
    <ThemeContext.Provider
      value={{
        theme,
        toggle() {
          setTheme((current) => (current === "light" ? "dark" : "light"))
        },
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeContext)
}
