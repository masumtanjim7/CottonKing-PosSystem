"use client";

import Link from "next/link";
import { ArrowLeft, Layers } from "lucide-react";

import AppShell from "@/components/layout/AppShell";

interface ModulePlaceholderProps {
  title: string;
  description: string;
  apiEndpoint: string;
}

export default function ModulePlaceholder({
  title,
  description,
  apiEndpoint,
}: ModulePlaceholderProps) {
  return (
    <AppShell title={title} subtitle={description}>
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-8 sm:p-10 text-center max-w-2xl mx-auto mt-6">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
          <Layers className="h-7 w-7 text-emerald-400" />
        </div>
        <h2 className="text-xl font-semibold text-white">{title}</h2>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          {description}
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2 text-xs font-mono text-emerald-300">
          <span>API Ready:</span>
          <span>{apiEndpoint}</span>
        </div>
        <div className="mt-6">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-white transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Live Dashboard</span>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
