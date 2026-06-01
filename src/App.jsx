import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { HealthProvider } from './context/HealthContext';
import { AuthProvider } from './context/AuthContext';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import Home from './pages/Home';
import Pharmacy from './pages/Pharmacy';
import HealthRecords from './pages/HealthRecords';
import DiseaseTracker from './pages/DiseaseTracker';
import HospitalFinder from './pages/HospitalFinder';
import AwarenessHub from './pages/AwarenessHub';
import DoctorsDirectory from './pages/DoctorsDirectory';

const WellnessAI = lazy(() => import('./pages/WellnessAI'));
import MentalHealthBot from './components/MentalHealthBot';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import Dashboard from './pages/Dashboard';

function App() {
  return (
    <Router>
      <AuthProvider>
        <HealthProvider>
          <div className="app">
            <Routes>
              {/* Auth Routes */}
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />

              {/* Protected Routes */}
              <Route
                path="/*"
                element={
                  <ProtectedRoute>
                    <div>
                      <Navbar />
                      <main>
                        <Routes>
                          <Route path="/" element={<Home />} />
                          <Route path="/dashboard" element={<Dashboard />} />
                          <Route path="/pharmacy" element={<Pharmacy />} />
                          <Route path="/records" element={<HealthRecords />} />
                          <Route path="/tracker" element={<DiseaseTracker />} />
                          <Route path="/hospitals" element={<HospitalFinder />} />
                          <Route path="/doctors" element={<DoctorsDirectory />} />
                          <Route path="/awareness" element={<AwarenessHub />} />
                          <Route
                            path="/wellness-ai"
                            element={
                              <Suspense fallback={<div className="pt-32 text-center text-slate-500">Loading Wellness AI…</div>}>
                                <WellnessAI />
                              </Suspense>
                            }
                          />
                        </Routes>
                      </main>
                      <MentalHealthBot />
                    </div>
                  </ProtectedRoute>
                }
              />
            </Routes>
          </div>
        </HealthProvider>
      </AuthProvider>
    </Router>
  );
}

export default App;
