import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearApiCache, getStoredToken } from '../lib/api';
import { ROLE_META } from '../lib/constants';
import { preloadRoute } from '../lib/routePreload';
import type { AuthUser, NotificationItem, RoleCode } from '../types';

const USER_CACHE_KEY = 'ksg_ocms_user_cache_v1';

function readCachedUser(): AuthUser | null {
  try {
    if (!getStoredToken()) return null;
    const raw = sessionStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AuthUser | null) {
  try {
    if (user) sessionStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else sessionStorage.removeItem(USER_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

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
  // Optimistic instant hydration from sessionStorage eliminates white-screen wait on page refresh
  const [user, setUser] = useState<AuthUser | null>(() => readCachedUser());
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()) && !readCachedUser());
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
        if (!active) return;
        setUser(me);
        writeCachedUser(me);
        if (me) {
          // Fetch notifications in background — never block portal rendering!
          api
            .getNotifications()
            .then((list) => {
              if (active) setNotifications(list);
            })
            .catch(() => {});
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
    writeCachedUser(resp.user);
    // Preload the destination dashboard chunk & warm its API data in parallel while navigating!
    const dest = ROLE_META[resp.user.role]?.homeRoute;
    if (dest) preloadRoute(dest);
    api.prefetchForRole(resp.user.role);
    // Load notifications non-blocking in background so login redirects immediately
    api
      .getNotifications()
      .then((list) => setNotifications(list))
      .catch(() => {});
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
      writeCachedUser(resp.user);
      preloadRoute('/participant');
      api
        .getNotifications()
        .then((list) => setNotifications(list))
        .catch(() => {});
      return resp.user;
    },
    []
  );

  const logout = useCallback(async () => {
    writeCachedUser(null);
    clearApiCache();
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
