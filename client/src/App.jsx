import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import UploadDocument from './pages/UploadDocument.jsx';
import ReviewExtraction from './pages/ReviewExtraction.jsx';
import RecoveryPlan from './pages/RecoveryPlan.jsx';
import Reminders from './pages/Reminders.jsx';
import Chatbot from './pages/Chatbot.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />

      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/upload" element={<UploadDocument />} />
        <Route path="/review" element={<ReviewExtraction />} />
        <Route path="/plan" element={<RecoveryPlan />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/chat" element={<Chatbot />} />
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
