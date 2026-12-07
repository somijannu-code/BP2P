'use client';

// Public site shell: header, full-width content, footer. (The old role sidebar is retired: its
// section links did nothing on this page, and portals have their own shells.)
import React from 'react';
import { Header } from './Header';
import { Footer } from './Footer';

interface AppShellProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  openGrievance?: () => void;
  children: React.ReactNode;
}

export function AppShell({ activeTab, setActiveTab, openGrievance, children }: AppShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 transition-colors">
      <Header activeTab={activeTab} setActiveTab={setActiveTab} openGrievance={openGrievance} />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">{children}</main>
      <Footer openGrievance={openGrievance} />
    </div>
  );
}
