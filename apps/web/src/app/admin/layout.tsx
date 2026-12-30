'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/layout/admin-sidebar';
import { useAuth } from '@/contexts/AuthContext';
import { Loader2 } from 'lucide-react';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const isLogin = pathname === '/admin/login';

  useEffect(() => {
    if (isLoading) return;
    if (isLogin) {
      if (user?.role === 'platform_admin') router.replace('/admin/clients');
      else if (user) router.replace('/dashboard');
      return;
    }
    if (!user) {
      router.replace('/admin/login');
      return;
    }
    if (user.role !== 'platform_admin') {
      router.replace('/dashboard');
    }
  }, [user, isLoading, router, isLogin]);

  if (isLogin) return <>{children}</>;

  if (isLoading || !user || user.role !== 'platform_admin') {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F8F8F8]">
        <Loader2 className="w-8 h-8 animate-spin text-[#B9EB32]" />
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-[#F8F8F8]">
      <AdminSidebar />
      <div className="flex flex-col flex-1 overflow-hidden min-w-0">
        <header className="h-14 border-b border-[#D0DCE6] bg-white flex items-center justify-between px-6 shrink-0">
          <div>
            <p className="text-sm font-black text-[#000820]">Admin portal</p>
            <p className="text-[11px] text-[#487898]">Clients, licenses, and configuration</p>
          </div>
          <p className="text-[13px] font-bold text-[#000820]">{user.username}</p>
        </header>
        <main className="flex-1 overflow-auto p-6">{children}</main>
      </div>
    </div>
  );
}
