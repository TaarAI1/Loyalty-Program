'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type Portal = 'admin' | 'client';

export interface AuthUser {
  id: number;
  username: string;
  role: 'admin' | 'user' | 'platform_admin';
  tenantId?: string | null;
  tenantName?: string | null;
  tenantSlug?: string | null;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  activeTenantId: string | null;
  activeTenantName: string | null;
  portal: Portal | null;
  login: (username: string, password: string, portal?: Portal) => Promise<AuthUser>;
  logout: () => void;
  selectTenant: (tenantId: string, tenantName: string) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

function applyTenantHeader(tenantId: string | null) {
  if (tenantId) api.defaults.headers.common['X-Tenant-Id'] = tenantId;
  else delete api.defaults.headers.common['X-Tenant-Id'];
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTenantId, setActiveTenantId] = useState<string | null>(null);
  const [activeTenantName, setActiveTenantName] = useState<string | null>(null);
  const [portal, setPortal] = useState<Portal | null>(null);

  useEffect(() => {
    const stored = typeof window !== 'undefined' ? localStorage.getItem('loyalty_token') : null;
    const storedUser = typeof window !== 'undefined' ? localStorage.getItem('loyalty_user') : null;
    const storedTenant = typeof window !== 'undefined' ? localStorage.getItem('loyalty_tenant_id') : null;
    const storedTenantName = typeof window !== 'undefined' ? localStorage.getItem('loyalty_tenant_name') : null;
    const storedPortal = typeof window !== 'undefined' ? localStorage.getItem('loyalty_portal') : null;
    if (stored && storedUser) {
      const parsed = JSON.parse(storedUser) as AuthUser;
      setToken(stored);
      setUser(parsed);
      api.defaults.headers.common['Authorization'] = `Bearer ${stored}`;
      const tenantId = parsed.role === 'platform_admin' ? storedTenant : parsed.tenantId ?? null;
      const tenantName = parsed.role === 'platform_admin' ? storedTenantName : parsed.tenantName ?? null;
      setActiveTenantId(tenantId);
      setActiveTenantName(tenantName);
      applyTenantHeader(parsed.role === 'platform_admin' ? tenantId : null);
      const restoredPortal: Portal = parsed.role === 'platform_admin' ? 'admin' : 'client';
      setPortal(storedPortal === 'admin' || storedPortal === 'client' ? storedPortal : restoredPortal);
    }
    setIsLoading(false);
  }, []);

  const login = useCallback(async (username: string, password: string, portal: Portal = 'client') => {
    const res = await api.post('/auth/login', { username, password, portal });
    const { access_token, user: authUser } = res.data as { access_token: string; user: AuthUser };
    setToken(access_token);
    setUser(authUser);
    localStorage.setItem('loyalty_token', access_token);
    localStorage.setItem('loyalty_user', JSON.stringify(authUser));
    localStorage.setItem('loyalty_portal', portal);
    api.defaults.headers.common['Authorization'] = `Bearer ${access_token}`;
    setPortal(portal);
    setActiveTenantId(authUser.role === 'platform_admin' ? null : authUser.tenantId ?? null);
    setActiveTenantName(authUser.role === 'platform_admin' ? null : authUser.tenantName ?? null);
    localStorage.removeItem('loyalty_tenant_id');
    localStorage.removeItem('loyalty_tenant_name');
    applyTenantHeader(null);
    queryClient.clear();
    return authUser;
  }, [queryClient]);

  const selectTenant = useCallback((tenantId: string, tenantName: string) => {
    setActiveTenantId(tenantId);
    setActiveTenantName(tenantName);
    localStorage.setItem('loyalty_tenant_id', tenantId);
    localStorage.setItem('loyalty_tenant_name', tenantName);
    applyTenantHeader(tenantId);
    queryClient.clear();
  }, [queryClient]);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    setActiveTenantId(null);
    setActiveTenantName(null);
    localStorage.removeItem('loyalty_token');
    localStorage.removeItem('loyalty_user');
    localStorage.removeItem('loyalty_portal');
    localStorage.removeItem('loyalty_tenant_id');
    localStorage.removeItem('loyalty_tenant_name');
    delete api.defaults.headers.common['Authorization'];
    applyTenantHeader(null);
    queryClient.clear();
    setPortal(null);
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, token, isLoading, portal, activeTenantId, activeTenantName, login, logout, selectTenant }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
