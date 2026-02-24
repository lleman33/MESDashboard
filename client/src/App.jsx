import { useState, useEffect } from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import SupervisorDashboard from './components/SupervisorDashboard'
import WorkOrderBoard from './components/WorkOrderBoard'
import OperatorSelectWO from './components/OperatorSelectWO'
import OperatorExecution from './components/OperatorExecution'
import './App.css'

function App() {
  const [health, setHealth] = useState(null)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => setHealth(data))
      .catch(() => setHealth({ ok: false }))
  }, [])

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'))

  return (
    <BrowserRouter>
      <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
      <div className="app">
        <header className="app-header">
          <div className="header-left">
            <h1>Wet Wipes Execution Dashboard</h1>
            <nav className="app-nav">
              <NavLink to="/" end>Dashboard</NavLink>
              <NavLink to="/workorders">Work Orders</NavLink>
              <NavLink to="/operator">Operator</NavLink>
            </nav>
          </div>
          <div className="header-right">
            <span className={`connection-status ${health?.ok ? 'connected' : 'disconnected'}`}>
              {health === null ? '...' : health.ok ? 'Connected' : 'Disconnected'}
            </span>
            <button className="theme-toggle" onClick={toggleTheme} title="Toggle dark mode">
              {theme === 'light' ? '\u{1F319}' : '\u{2600}\u{FE0F}'}
            </button>
          </div>
        </header>

        <main className="app-main">
          <Routes>
            <Route path="/" element={<SupervisorDashboard />} />
            <Route path="/workorders" element={<WorkOrderBoard />} />
            <Route path="/operator" element={<OperatorSelectWO />} />
            <Route path="/operator/:id" element={<OperatorExecution />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

export default App
