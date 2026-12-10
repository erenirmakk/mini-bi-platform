import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../api/client';
import { useAuth } from './AuthContext';

const DashboardContext = createContext(null);

export function DashboardProvider({ children }) {
  const { user } = useAuth();
  const [dashboards, setDashboards] = useState([]);
  const [loadingDashboards, setLoadingDashboards] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const refreshDashboards = useCallback(async () => {
    if (!user) {
      setDashboards([]);
      return [];
    }
    setLoadingDashboards(true);
    try {
      const { data } = await api.get('/api/dashboards');
      setDashboards(data);
      return data;
    } catch {
      return [];
    } finally {
      setLoadingDashboards(false);
    }
  }, [user]);

  useEffect(() => {
    refreshDashboards();
  }, [refreshDashboards]);

  const createDashboard = async ({ title, description, department_id = null, status = 'draft' }) => {
    const { data } = await api.post('/api/dashboards', {
      title,
      description,
      department_id,
      status,
    });
    await refreshDashboards();
    return data;
  };

  const updateDashboard = async (id, payload) => {
    const { data } = await api.put(`/api/dashboards/${id}`, payload);
    await refreshDashboards();
    return data;
  };

  const updateDashboardStatus = async (id, status) => {
    const { data } = await api.patch(`/api/dashboards/${id}/status`, { status });
    await refreshDashboards();
    return data;
  };

  const deleteDashboard = async (id) => {
    await api.delete(`/api/dashboards/${id}`);
    return await refreshDashboards();
  };

  return (
    <DashboardContext.Provider
      value={{
        dashboards,
        loadingDashboards,
        refreshDashboards,
        createDashboard,
        updateDashboard,
        updateDashboardStatus,
        deleteDashboard,
        createModalOpen,
        setCreateModalOpen,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboards() {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error('useDashboards must be used within DashboardProvider');
  }
  return ctx;
}
