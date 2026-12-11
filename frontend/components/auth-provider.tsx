"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  api,
  clearLegacyStorage,
  registerUnauthorizedHandler,
  resetCsrfToken,
} from "@/lib/api";
import type { TokenResponse, User } from "@/lib/types";

export interface AddCollegePayload {
  name: string;
  short_name?: string;
  city: string;
  area?: string;
  lat: number;
  lng: number;
  email_domain?: string;
}

export interface SignupPayload {
  name: string;
  email: string;
  password: string;
  otp_code?: string;
  college_id?: number;
  college?: string;
  new_college?: AddCollegePayload;
  branch?: string;
  semester?: number;
  home_area: string;
  usual_departure: string;
  preferred_gender?: string;
  phone?: string;
  phone_visible?: boolean;
  emergency_contact?: string;
  has_vehicle?: boolean;
  dl_verification_token?: string;
  dl_pending_review_token?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  adminLogin: (email: string, password: string) => Promise<User>;
  signup: (payload: SignupPayload) => Promise<User>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refresh: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/admin/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    clearLegacyStorage();
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      resetCsrfToken();
      setUser(null);
      if (pathname && !PUBLIC_PATHS.has(pathname)) {
        router.replace("/login");
      }
    });
    return () => registerUnauthorizedHandler(null);
  }, [pathname, router]);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<User>("/api/me");
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const syncFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      refresh();
    };
    window.addEventListener("focus", syncFocus);
    document.addEventListener("visibilitychange", syncFocus);
    return () => {
      window.removeEventListener("focus", syncFocus);
      document.removeEventListener("visibilitychange", syncFocus);
    };
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<TokenResponse>("/api/auth/login", {
      email,
      password,
    });
    setUser(res.user);
    return res.user;
  }, []);

  const adminLogin = useCallback(async (email: string, password: string) => {
    const res = await api.post<TokenResponse>("/api/auth/admin-login", {
      email,
      password,
    });
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async (payload: SignupPayload) => {
    const res = await api.post<TokenResponse>("/api/auth/signup", payload);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/api/auth/logout", {});
    } catch {
      // Clear local state even if backend session was already expired
    } finally {
      resetCsrfToken();
      setUser(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await api.post("/api/auth/logout-all", {});
    } finally {
      resetCsrfToken();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, adminLogin, signup, logout, logoutAll, refresh, setUser }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
