import React from 'react';

interface SkeletonBlockProps {
  className?: string;
}

export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`skeleton-shimmer rounded-xl border border-[var(--line)]/60 ${className}`}
  />
);

export const AdminOverviewSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading Management Desk"
    className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col lg:flex-row"
  >
    {/* Desktop Sidebar Skeleton */}
    <div className="hidden lg:flex lg:flex-col w-[260px] shrink-0 border-r border-[var(--line)] bg-[var(--bg-alt)] p-5 space-y-5">
      <div className="space-y-2 pb-4 border-b border-[var(--line)]">
        <SkeletonBlock className="h-6 w-40 rounded-lg" />
        <SkeletonBlock className="h-3 w-28 rounded-md" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 8 }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-10 w-full rounded-xl" />
        ))}
      </div>
    </div>

    {/* Main Area Skeleton */}
    <div className="flex-1 min-w-0">
      <div className="border-b border-[var(--line)] bg-[var(--bg-alt)]/70 px-4 sm:px-8 py-4 flex items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-6 w-48 rounded-lg" />
          <SkeletonBlock className="h-3 w-64 max-w-[60vw] rounded-md" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-24 rounded-full" />
          <SkeletonBlock className="h-9 w-24 rounded-full hidden sm:block" />
        </div>
      </div>

      <div className="max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className={`bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5 space-y-3 ${
                idx === 4 ? 'col-span-2 lg:col-span-1' : ''
              }`}
            >
              <SkeletonBlock className="h-3 w-20 rounded-md" />
              <SkeletonBlock className="h-8 w-16 rounded-lg" />
            </div>
          ))}
        </div>

        <SkeletonBlock className="h-16 w-full rounded-2xl" />

        <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-5 w-44 rounded-lg" />
            <SkeletonBlock className="h-9 w-48 max-w-[45vw] rounded-xl" />
          </div>
          <div className="space-y-3 pt-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-4 py-3 border-t border-[var(--line)]/70"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <SkeletonBlock className="h-9 w-9 rounded-full shrink-0" />
                  <div className="space-y-2 flex-1 max-w-[260px]">
                    <SkeletonBlock className="h-3.5 w-4/5 rounded-md" />
                    <SkeletonBlock className="h-3 w-3/5 rounded-md" />
                  </div>
                </div>
                <SkeletonBlock className="h-7 w-20 rounded-lg shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
    <span className="sr-only">Loading Management Desk…</span>
  </div>
);

export const AdminDataSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Syncing platform records"
    className="space-y-5"
  >
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
      {Array.from({ length: 5 }).map((_, idx) => (
        <div
          key={idx}
          className={`bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5 space-y-3 ${
            idx === 4 ? 'col-span-2 lg:col-span-1' : ''
          }`}
        >
          <SkeletonBlock className="h-3 w-20 rounded-md" />
          <SkeletonBlock className="h-8 w-16 rounded-lg" />
        </div>
      ))}
    </div>
    <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-3">
      {Array.from({ length: 5 }).map((_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-4 py-3 border-t border-[var(--line)]/60 first:border-t-0"
        >
          <div className="space-y-2 flex-1 max-w-[280px]">
            <SkeletonBlock className="h-3.5 w-4/5 rounded-md" />
            <SkeletonBlock className="h-3 w-3/5 rounded-md" />
          </div>
          <SkeletonBlock className="h-7 w-24 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
    <span className="sr-only">Loading platform records…</span>
  </div>
);

export const DashboardSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading Member Dashboard"
    className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col lg:flex-row"
  >
    <div className="hidden lg:flex lg:flex-col w-[240px] shrink-0 border-r border-[var(--line)] bg-[var(--bg-alt)] p-5 space-y-4">
      <SkeletonBlock className="h-7 w-36 rounded-lg" />
      <div className="space-y-2 pt-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-10 w-full rounded-xl" />
        ))}
      </div>
    </div>
    <div className="flex-1 max-w-[1160px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <SkeletonBlock className="h-8 w-52 rounded-xl" />
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-24 rounded-full" />
          <SkeletonBlock className="h-9 w-20 rounded-full" />
        </div>
      </div>

      {/* Unified Wallet / Balance Hero Skeleton */}
      <div className="rounded-3xl border border-[var(--line)] bg-[var(--bg-card)] p-6 sm:p-8 space-y-4">
        <SkeletonBlock className="h-3.5 w-32 rounded-md" />
        <SkeletonBlock className="h-12 w-56 max-w-[75vw] rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-16 w-full rounded-2xl" />
          ))}
        </div>
      </div>

      {/* Stage & Check-in Grid Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SkeletonBlock className="h-64 w-full rounded-3xl" />
        <SkeletonBlock className="h-64 w-full rounded-3xl" />
      </div>
    </div>
    <span className="sr-only">Loading Member Dashboard…</span>
  </div>
);

export const VolunteerSkeleton: React.FC = () => (
  <div
    role="status"
    aria-live="polite"
    aria-label="Loading Volunteer Hub"
    className="min-h-screen bg-[var(--bg)] text-[var(--text)]"
  >
    <div className="border-b border-[var(--line)] bg-[var(--bg-alt)]/70 px-4 sm:px-8 py-4 flex items-center justify-between">
      <SkeletonBlock className="h-8 w-40 rounded-full" />
      <SkeletonBlock className="h-8 w-28 rounded-full" />
    </div>
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="space-y-3 max-w-[680px]">
        <SkeletonBlock className="h-3.5 w-36 rounded-md" />
        <SkeletonBlock className="h-12 w-full rounded-xl" />
        <SkeletonBlock className="h-4 w-4/5 rounded-md" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-[var(--line)] bg-[var(--bg-card)] p-5 space-y-3"
          >
            <SkeletonBlock className="h-40 w-full rounded-xl" />
            <SkeletonBlock className="h-5 w-3/4 rounded-md" />
            <SkeletonBlock className="h-3.5 w-full rounded-md" />
            <SkeletonBlock className="h-10 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </div>
    <span className="sr-only">Loading Volunteer Hub…</span>
  </div>
);

export const SyncBanner: React.FC<{
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}> = ({ message, onRetry, retryLabel = 'Retry' }) => (
  <div
    role="alert"
    className="fixed top-20 left-1/2 -translate-x-1/2 z-[290] w-[calc(100%-2rem)] max-w-[540px] rounded-2xl border border-[var(--warning)]/50 bg-[var(--bg-card)]/95 backdrop-blur-md px-4 py-2.5 shadow-xl flex items-center justify-between gap-3 text-xs"
  >
    <span className="text-[var(--text)] font-medium leading-snug">{message}</span>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 min-h-[32px] px-3 py-1 rounded-full bg-[var(--gold)] text-[#0a0a0c] font-semibold border-0 cursor-pointer hover:opacity-90"
      >
        {retryLabel}
      </button>
    )}
  </div>
);
