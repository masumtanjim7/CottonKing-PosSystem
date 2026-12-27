"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Crown } from "lucide-react";

import { getDefaultRouteForRole } from "@/lib/permissions";
import { useAuthStore } from "@/store/authStore";

export default function RootRedirectPage() {
  const router = useRouter();
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const staffProfile = useAuthStore((s) => s.staffProfile);

  useEffect(() => {
    if (!hasHydrated) return;
    if (isAuthenticated && accessToken) {
      router.replace(getDefaultRouteForRole(user, staffProfile));
    } else {
      router.replace("/login");
    }
  }, [hasHydrated, isAuthenticated, accessToken, user, staffProfile, router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b1120] text-slate-200 gap-4">
      <div className="h-14 w-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-950/50">
        <Crown className="h-7 w-7 text-emerald-400" />
      </div>
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
        <span>Initializing CottonKing POS...</span>
      </div>
    </div>
  );
}
