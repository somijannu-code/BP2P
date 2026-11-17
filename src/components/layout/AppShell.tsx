'use client';

import React, { useState } from 'react';
import { Header } from './Header';
import { RoleSidebar } from './RoleSidebar';
import { Footer } from './Footer';

interface AppShellProps {
  effectiveRole: string;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  openKyc: () => void;
  openStatement: () => void;
  openGrievance?: () => void;
  onSelectRole: (role: 'LENDER' | 'BORROWER' | 'ADMIN' | 'PUBLIC') => void;
  children: React.ReactNode;
}

export function AppShell({
  effectiveRole,
  activeTab,
  setActiveTab,
  openKyc,
  openStatement,
  openGrievance,
  onSelectRole,
  children,
}: AppShellProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Fixed Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        openKyc={openKyc}
        openStatement={openStatement}
        openGrievance={openGrievance}
        isSidebarOpen={isSidebarOpen}
        toggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        effectiveRole={effectiveRole}
        onSelectRole={onSelectRole}
      />

      {/* Main Body with Sidebar */}
      <div className="flex-1 flex max-w-7xl w-full mx-auto">
        <RoleSidebar
          effectiveRole={effectiveRole}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
          onSelectRole={onSelectRole}
        />

        {/* Content Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Footer */}
      <Footer openGrievance={openGrievance} />
    </div>
  );
}
