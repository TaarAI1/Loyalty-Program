'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2, ArrowRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';

export default function AdminLoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password.trim()) return;
    setLoading(true);
    try {
      await login(username.trim(), password, 'admin');
      router.push('/admin/clients');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#000820] px-6">
      <div className="w-full max-w-[420px] bg-white rounded-2xl p-8 shadow-xl">
        <Image
          src="/brand/logo-navy.png"
          alt="Loyalty Plus"
          width={200}
          height={48}
          className="h-10 w-auto object-contain object-left mb-8"
          priority
        />
        <h1 className="text-[28px] font-black text-[#000820] mb-1.5 tracking-tight">Admin portal</h1>
        <p className="text-[#487898] text-sm mb-8">Sign in to manage clients, licenses, and configuration.</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold text-[#487898] mb-2 uppercase tracking-widest">Username</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              className="w-full h-12 px-4 rounded-xl border border-[#D0DCE6] bg-[#F5F7FA] text-[#000820] text-sm font-medium focus:outline-none focus:border-[#B9EB32] focus:ring-2 focus:ring-[#B9EB32]/25"
              autoFocus
              autoComplete="username"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[#487898] mb-2 uppercase tracking-widest">Password</label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full h-12 pl-4 pr-12 rounded-xl border border-[#D0DCE6] bg-[#F5F7FA] text-[#000820] text-sm font-medium focus:outline-none focus:border-[#B9EB32] focus:ring-2 focus:ring-[#B9EB32]/25"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A0AEC0]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={loading || !username || !password}
            className="w-full h-12 mt-2 bg-[#B9EB32] hover:bg-[#A6D42A] disabled:opacity-40 text-[#000820] font-black rounded-xl text-sm flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="text-center text-[#A0AEC0] text-xs mt-8">
          <Link href="/login" className="font-semibold text-[#487898] hover:text-[#000820]">Client portal login</Link>
        </p>
      </div>
    </div>
  );
}
