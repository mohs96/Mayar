import { create } from 'zustand';
import { BaseUser, Student } from '../types';

interface AuthState {
  user: BaseUser | Student | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  authError: string | null;
  setUser: (user: BaseUser | Student | null) => void;
  setLoading: (loading: boolean) => void;
  setAuthError: (error: string | null) => void;
  failAuth: (error: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  authError: null,
  setUser: (user) =>
    set((state) => ({
      user,
      isAuthenticated: !!user,
      isLoading: false,
      authError: user ? null : state.authError,
    })),
  setLoading: (isLoading) => set({ isLoading }),
  setAuthError: (error) => set({ authError: error }),
  failAuth: (error) => set({ user: null, isAuthenticated: false, isLoading: false, authError: error }),
  logout: () => set({ user: null, isAuthenticated: false, isLoading: false, authError: null }),
}));
