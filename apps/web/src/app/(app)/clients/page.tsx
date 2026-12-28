'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  _count?: { users: number };
}

export default function ClientsPage() {
  const { user, selectTenant } = useAuth();
  const router = useRouter();
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: '', slug: '', adminUsername: '', adminPassword: '' });

  useEffect(() => {
    if (user && user.role !== 'platform_admin') router.replace('/dashboard');
  }, [user, router]);

  async function load() {
    setLoading(true);
    try {
      const res = await api.get('/tenants');
      setTenants(res.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load clients');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (user?.role === 'platform_admin') void load();
  }, [user]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post('/tenants', form);
      toast.success('Client created');
      setForm({ name: '', slug: '', adminUsername: '', adminPassword: '' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create client');
    }
  }

  function openClient(tenant: TenantRow) {
    selectTenant(tenant.id, tenant.name);
    router.push('/dashboard');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-[#000820]">Clients</h1>
        <p className="text-sm text-[#487898] mt-1">Each client has isolated customers, points, stores, and messaging settings.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><Plus className="w-4 h-4" /> Add client</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-2">
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Client name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Slug" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} required />
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Admin username" value={form.adminUsername} onChange={(e) => setForm({ ...form, adminUsername: e.target.value })} required />
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Admin password" type="password" value={form.adminPassword} onChange={(e) => setForm({ ...form, adminPassword: e.target.value })} required minLength={6} />
            <div className="md:col-span-2">
              <Button type="submit">Create client</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-3">
        {loading && <p className="text-sm text-[#487898]">Loading clients…</p>}
        {tenants.map((tenant) => (
          <button
            key={tenant.id}
            type="button"
            onClick={() => openClient(tenant)}
            className="text-left bg-white border border-[#D0DCE6] rounded-xl p-4 hover:border-[#B9EB32] transition-colors"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#F4FCE3] flex items-center justify-center">
                  <Building2 className="w-5 h-5 text-[#000820]" />
                </div>
                <div>
                  <p className="font-bold text-[#000820]">{tenant.name}</p>
                  <p className="text-xs text-[#487898]">{tenant.slug} · {tenant._count?.users ?? 0} users</p>
                </div>
              </div>
              <span className="text-xs font-bold uppercase tracking-wide text-[#487898]">{tenant.status}</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
