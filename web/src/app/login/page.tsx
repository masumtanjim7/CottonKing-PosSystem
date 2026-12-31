"use client";

import { FormEvent, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { AxiosError } from "axios";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  User,
  X,
} from "lucide-react";

import api from "@/lib/api";
import { getDefaultRouteForRole } from "@/lib/permissions";
import { useAuthStore } from "@/store/authStore";

export default function LoginPage() {
  const router = useRouter();
  const login = useAuthStore((s) => s.login);
  const isLoading = useAuthStore((s) => s.isLoading);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const staffProfile = useAuthStore((s) => s.staffProfile);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lockoutMinutes, setLockoutMinutes] = useState<number | null>(null);

  // Forgot Password Modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  useEffect(() => {
    if (hasHydrated && isAuthenticated && accessToken) {
      router.replace(getDefaultRouteForRole(user, staffProfile));
    }
  }, [hasHydrated, isAuthenticated, accessToken, user, staffProfile, router]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setLockoutMinutes(null);

    const trimmed = identifier.trim();
    if (!trimmed || !password) {
      setErrorMessage("Please enter your username or phone number and password.");
      return;
    }

    try {
      const data = await login(trimmed, password);
      router.replace(getDefaultRouteForRole(data.user, data.staff_profile));
    } catch (err) {
      const axiosErr = err as AxiosError<{
        detail?: string;
        remaining_minutes?: number;
      }>;
      const status = axiosErr.response?.status;
      const payload = axiosErr.response?.data;

      if (status === 429) {
        const mins =
          typeof payload?.remaining_minutes === "number"
            ? payload.remaining_minutes
            : 10;
        setLockoutMinutes(mins);
        setErrorMessage(
          payload?.detail ||
            `Too many failed login attempts. Try again in ${mins} minute(s).`
        );
      } else if (payload?.detail) {
        setErrorMessage(payload.detail);
      } else if (status === 401) {
        setErrorMessage(
          "Invalid username/phone or password. Please try again."
        );
      } else {
        setErrorMessage(
          "Unable to reach the CottonKing server. Check that the backend API is running."
        );
      }
    }
  }

  async function handleForgotSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setForgotError(null);
    setForgotSuccess(null);

    const trimmed = forgotIdentifier.trim();
    if (!trimmed) {
      setForgotError("Please enter your username or phone number.");
      return;
    }

    setForgotLoading(true);
    try {
      const { data } = await api.post<{ detail: string }>(
        "/core/auth/forgot-password/",
        { identifier: trimmed }
      );
      setForgotSuccess(
        data.detail ||
          "Your reset request has been sent. SuperAdmin has been notified."
      );
    } catch {
      setForgotError(
        "Unable to submit password reset request right now. Please try again."
      );
    } finally {
      setForgotLoading(false);
    }
  }

  function openForgotModal() {
    setForgotIdentifier(identifier.trim());
    setForgotError(null);
    setForgotSuccess(null);
    setForgotOpen(true);
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#070b14] flex items-center justify-center p-4 sm:p-6">
      {/* Ambient layered gradient glows */}
      <div className="pointer-events-none absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-emerald-500/15 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-40 -right-28 h-[28rem] w-[28rem] rounded-full bg-sky-500/15 blur-[130px]" />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.04]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, #e2e8f0 1px, transparent 0)",
          backgroundSize: "28px 28px",
        }}
      />

      <div className="relative z-10 w-full max-w-md">
        {/* Brand Header */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400/20 via-emerald-500/10 to-sky-500/20 border border-emerald-400/30 shadow-xl shadow-emerald-950/40 backdrop-blur-xl overflow-hidden p-2">
            <Image
              src="/assets/cottonking_logo.png"
              alt="CottonKing"
              width={56}
              height={56}
              priority
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            CottonKing
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Wholesale Distribution, Inventory &amp; Accounting
          </p>
        </div>

        {/* Glassmorphic Login Card */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/70 p-6 sm:p-8 shadow-2xl shadow-black/60 backdrop-blur-2xl">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">Staff Sign In</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Sign in with your CottonKing username or phone number
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              JWT Secured
            </span>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className={`mb-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${
                lockoutMinutes !== null
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-100"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-200"
              }`}
            >
              {lockoutMinutes !== null ? (
                <Clock className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-400 mt-0.5 shrink-0" />
              )}
              <div>
                <p>{errorMessage}</p>
                {lockoutMinutes !== null && (
                  <p className="mt-1 text-xs text-amber-300/90">
                    Lockout countdown: ~{lockoutMinutes} minute
                    {lockoutMinutes === 1 ? "" : "s"} remaining. Need immediate
                    access? Use &ldquo;Forgot Password?&rdquo; below to alert
                    SuperAdmin.
                  </p>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="identifier"
                className="block text-xs font-medium uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Username or Phone Number
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter username or phone (e.g. 017...)"
                  disabled={isLoading}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 pl-10 pr-4 py-3 text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="password"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-300"
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={openForgotModal}
                  className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isLoading}
                  className="w-full rounded-xl border border-slate-700/80 bg-slate-950/70 pl-10 pr-11 py-3 text-sm text-white placeholder:text-slate-500 outline-none transition focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-200 transition"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:from-emerald-400 hover:to-teal-400 focus:outline-none focus:ring-2 focus:ring-emerald-400/60 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign In to Workspace</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-slate-500">
          CottonKing Operations &bull; Currency: BDT (&#2547;) &bull; Asia/Dhaka
        </p>
      </div>

      {/* In-App Forgot Password Modal */}
      {forgotOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#0f172a] p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15">
                  <KeyRound className="h-4 w-4 text-emerald-400" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    Request Password Reset
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    SuperAdmin will receive an instant alert
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {forgotSuccess ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-100 leading-relaxed">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{forgotSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 py-2.5 text-xs font-bold text-slate-950 transition cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                {forgotError && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
                    <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    <span>{forgotError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="forgot-identifier"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Username or Phone Number
                  </label>
                  <input
                    id="forgot-identifier"
                    type="text"
                    required
                    autoFocus
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder="e.g. sales_rahim or 01711..."
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(false)}
                    className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={forgotLoading}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60 cursor-pointer"
                  >
                    {forgotLoading && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>Request Reset</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
