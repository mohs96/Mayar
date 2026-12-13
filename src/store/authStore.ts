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
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  authError: null,
  setUser: (user) => set({ user, isAuthenticated: !!user, isLoading: false, authError: null }),
  setLoading: (isLoading) => set({ isLoading }),
  setAuthError: (error) => set({ authError: error }),
  logout: () => set({ user: null, isAuthenticated: false, isLoading: false, authError: null }),
}));
