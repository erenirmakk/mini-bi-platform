import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { DashboardProvider } from './context/DashboardContext';
import SidebarLayout from './components/SidebarLayout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ReportBuilder from './pages/ReportBuilder';
import DataSources from './pages/DataSources';
import AdminManagement from './pages/AdminManagement';
import Alerts from './pages/Alerts';

export default function App() {
  return (
    <AuthProvider>
      <DashboardProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              path="/"
              element={
                <SidebarLayout>
                  <Dashboard />
                </SidebarLayout>
              }
            />
            <Route
              path="/dashboards/:dashboardId"
              element={
                <SidebarLayout>
                  <Dashboard />
                </SidebarLayout>
              }
            />
            <Route
              path="/builder"
              element={
                <SidebarLayout>
                  <ReportBuilder />
                </SidebarLayout>
              }
            />
            <Route
              path="/datasources"
              element={
                <SidebarLayout>
                  <DataSources />
                </SidebarLayout>
              }
            />
            <Route
              path="/admin"
              element={
                <SidebarLayout>
                  <AdminManagement />
                </SidebarLayout>
              }
            />
            <Route
              path="/alerts"
              element={
                <SidebarLayout>
                  <Alerts />
                </SidebarLayout>
              }
            />
          </Routes>
        </BrowserRouter>
      </DashboardProvider>
    </AuthProvider>
  );
}