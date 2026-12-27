import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { ROLE_META } from '../lib/constants';
import type { AuthUser, NotificationItem, RoleCode } from '../types';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  registerParticipant: (payload: {
    registration_number?: string;
    email: string;
    password: string;
    full_name: string;
    phone?: string;
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshNotifications: () => Promise<void>;
  hasRole: (...roles: RoleCode[]) => boolean;
  homeRoute: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const refreshNotifications = useCallback(async () => {
    try {
      const list = await api.getNotifications();
      setNotifications(list);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await api.me();
        if (active) {
          setUser(me);
          if (me) {
            const list = await api.getNotifications().catch(() => []);
            if (active) setNotifications(list);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    const resp = await api.login(identifier, password);
    setUser(resp.user);
    const list = await api.getNotifications().catch(() => []);
    setNotifications(list);
    return resp.user;
  }, []);

  const registerParticipant = useCallback(
    async (payload: {
      registration_number?: string;
      email: string;
      password: string;
      full_name: string;
      phone?: string;
    }) => {
      const resp = await api.registerParticipant(payload);
      if (!resp.user) throw new Error('Account created! Please check your email or sign in.');
      setUser(resp.user);
      const list = await api.getNotifications().catch(() => []);
      setNotifications(list);
      return resp.user;
    },
    []
  );

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
    setNotifications([]);
  }, []);

  const hasRole = useCallback(
    (...roles: RoleCode[]) => {
      if (!user) return false;
      return roles.some((r) => user.roles.includes(r));
    },
    [user]
  );

  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const homeRoute = user ? ROLE_META[user.role]?.homeRoute || '/' : '/login';

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        notifications,
        unreadCount,
        login,
        registerParticipant,
        logout,
        refreshNotifications,
        hasRole,
        homeRoute,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
