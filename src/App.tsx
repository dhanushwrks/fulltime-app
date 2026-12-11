import { Navigate, Route, Routes } from "react-router-dom"
import { Frame } from "./components/Frame"
import { AccountPage } from "./screens/Account"
import { AdminPage } from "./screens/Admin"
import { HomePage } from "./screens/Home"
import { MatchPage } from "./screens/Match"
import { TournamentPage } from "./screens/Tournament"

export function App() {
  return (
    <Frame>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/t/:id" element={<TournamentPage />} />
        <Route path="/t/:id/:panel" element={<TournamentPage />} />
        <Route path="/m/:id" element={<MatchPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/admin/t/:id" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Frame>
  )
}
