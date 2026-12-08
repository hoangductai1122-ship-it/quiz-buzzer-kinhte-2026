import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import HomePage from './pages/HomePage.jsx';
import PlayerView from './pages/PlayerView.jsx';
import HostView from './pages/HostView.jsx';
import ProjectorView from './pages/ProjectorView.jsx';
import ObsOverlayView from './pages/ObsOverlayView.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/play" element={<PlayerView />} />
      <Route path="/host" element={<HostView />} />
      <Route path="/screen" element={<ProjectorView />} />
      <Route path="/obs" element={<ObsOverlayView />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
