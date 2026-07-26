import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import Login from './pages/Login'
import Projects from './pages/Projects'
import ProjectView from './pages/ProjectView'
import Workbench from './pages/Workbench'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Projects />} />
        <Route path="/projects/:projectId" element={<ProjectView />} />
        <Route path="/projects/:projectId/materials/:materialId" element={<Workbench />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </HashRouter>
  )
}
