import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from './components/AppLayout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import RecoveryPlan from './pages/RecoveryPlan.jsx';
import Reminders from './pages/Reminders.jsx';
import Chatbot from './pages/Chatbot.jsx';
import DailyCheckIn from './pages/DailyCheckIn.jsx';
import HospitalDischarges from './pages/HospitalDischarges.jsx';
import ClinicianPortal from './pages/ClinicianPortal.jsx';
import CoordinatorDashboard from './pages/CoordinatorDashboard.jsx';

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
        <Route path="/check-in" element={<DailyCheckIn />} />
        <Route path="/plan" element={<RecoveryPlan />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/chat" element={<Chatbot />} />
        <Route
          path="/discharges"
          element={
            <ProtectedRoute allowedRoles={['clinician', 'coordinator', 'admin']}>
              <HospitalDischarges />
            </ProtectedRoute>
          }
        />
        <Route
          path="/clinician"
          element={
            <ProtectedRoute allowedRoles={['clinician', 'coordinator', 'admin']}>
              <ClinicianPortal />
            </ProtectedRoute>
          }
        />
        <Route
          path="/coordinator"
          element={
            <ProtectedRoute allowedRoles={['clinician', 'coordinator', 'admin']}>
              <CoordinatorDashboard />
            </ProtectedRoute>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
