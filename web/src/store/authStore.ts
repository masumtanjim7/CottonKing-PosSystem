import { create } from "zustand";
import { persist } from "zustand/middleware";

import api, {
  clearStoredTokens,
  registerAuthSyncHandlers,
  setStoredTokens,
} from "@/lib/api";
import type {
  Branch,
  BranchSummary,
  LoginResponse,
  MeResponse,
  PaginatedResponse,
  StaffProfile,
  UserSummary,
} from "@/types/pos";

export function isSuperAdmin(
  user: UserSummary | null,
  staffProfile: StaffProfile | null
): boolean {
  if (!user) return false;
  if (user.is_superuser) return true;
  return staffProfile?.role === "SUPERADMIN";
}

export function canSwitchBranch(
  user: UserSummary | null,
  staffProfile: StaffProfile | null
): boolean {
  if (!user) return false;
  if (user.is_superuser) return true;
  return (
    staffProfile?.role === "SUPERADMIN" || staffProfile?.role === "ADMIN"
  );
}

interface AuthState {
  user: UserSummary | null;
  staffProfile: StaffProfile | null;
  branches: Branch[];
  selectedBranch: BranchSummary | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  hasHydrated: boolean;

  setHasHydrated: (hydrated: boolean) => void;
  setSelectedBranch: (branch: BranchSummary | null) => void;
  login: (identifier: string, password: string) => Promise<LoginResponse>;
  switchOperatorByPin: (posPin: string) => Promise<LoginResponse>;
  logout: () => void;
  fetchMe: () => Promise<MeResponse | null>;
  fetchBranches: () => Promise<Branch[]>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      staffProfile: null,
      branches: [],
      selectedBranch: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,
      isLoading: false,
      hasHydrated: false,

      setHasHydrated: (hydrated) => set({ hasHydrated: hydrated }),

      setSelectedBranch: (branch) => {
        const { user, staffProfile } = get();
        if (canSwitchBranch(user, staffProfile)) {
          set({ selectedBranch: branch });
        }
      },

      login: async (identifier: string, password: string) => {
        set({ isLoading: true });
        try {
          const { data } = await api.post<LoginResponse>("/auth/login/", {
            identifier,
            password,
          });
          setStoredTokens(data.access, data.refresh);

          set({
            user: data.user,
            staffProfile: data.staff_profile,
            selectedBranch: data.staff_profile.branch,
            accessToken: data.access,
            refreshToken: data.refresh,
            isAuthenticated: true,
            isLoading: false,
          });
          return data;
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      switchOperatorByPin: async (posPin: string) => {
        const { data } = await api.post<LoginResponse>(
          "/core/auth/pin-switch/",
          { pos_pin: posPin }
        );
        setStoredTokens(data.access, data.refresh);

        set((prev) => ({
          user: data.user,
          staffProfile: data.staff_profile,
          selectedBranch: data.staff_profile.branch ?? prev.selectedBranch,
          accessToken: data.access,
          refreshToken: data.refresh,
          isAuthenticated: true,
        }));
        return data;
      },

      logout: () => {
        clearStoredTokens();
        set({
          user: null,
          staffProfile: null,
          branches: [],
          selectedBranch: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
          isLoading: false,
        });
      },

      fetchMe: async () => {
        try {
          const { data } = await api.get<MeResponse>("/core/me/");
          const currentSelected = get().selectedBranch;
          const isAdmin = canSwitchBranch(data.user, data.staff_profile);

          set({
            user: data.user,
            staffProfile: data.staff_profile,
            isAuthenticated: true,
            selectedBranch: isAdmin
              ? currentSelected ?? data.staff_profile.branch
              : data.staff_profile.branch,
          });
          return data;
        } catch {
          return null;
        }
      },

      fetchBranches: async () => {
        try {
          const { data } = await api.get<PaginatedResponse<Branch>>(
            "/core/branches/",
            { params: { is_active: true, page_size: 100 } }
          );
          const list = Array.isArray(data.results) ? data.results : [];
          const primaryWarehouse =
            list.find((b) => b.branch_type === "WAREHOUSE") ?? list[0] ?? null;
          set({
            branches: list,
            selectedBranch: primaryWarehouse,
          });
          return list;
        } catch {
          return [];
        }
      },
    }),
    {
      name: "cottonking-auth-storage",
      partialize: (state) => ({
        user: state.user,
        staffProfile: state.staffProfile,
        selectedBranch: state.selectedBranch,
        accessToken: state.accessToken,
        refreshToken: state.refreshToken,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.accessToken) {
          setStoredTokens(state.accessToken, state.refreshToken);
        }
        state?.setHasHydrated(true);
      },
    }
  )
);

registerAuthSyncHandlers({
  onTokensRefreshed: (access, refresh) => {
    useAuthStore.setState((prev) => ({
      accessToken: access,
      refreshToken: refresh ?? prev.refreshToken,
      isAuthenticated: true,
    }));
  },
  onAuthFailure: () => {
    useAuthStore.getState().logout();
  },
});
