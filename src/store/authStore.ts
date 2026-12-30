import { create } from 'zustand';
import { BaseUser, Student } from '../types';

interface AuthState {
  user: BaseUser | Student | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  authError: string | null;
  isTransientError: boolean;
  setUser: (user: BaseUser | Student | null) => void;
  setLoading: (loading: boolean) => void;
  setAuthError: (error: string | null) => void;
  failAuth: (error: string, isTransient?: boolean) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  authError: null,
  isTransientError: false,
  setUser: (user) =>
    set((state) => ({
      user,
      isAuthenticated: !!user,
      isLoading: false,
      authError: user ? null : state.authError,
      isTransientError: false,
    })),
  setLoading: (isLoading) => set({ isLoading }),
  setAuthError: (error) => set({ authError: error }),
  failAuth: (error, isTransient = false) =>
    set({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      authError: error,
      isTransientError: isTransient,
    }),
  logout: () =>
    set({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      authError: null,
      isTransientError: false,
    }),
}));
