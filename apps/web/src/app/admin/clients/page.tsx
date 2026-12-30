'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Building2, Plus } from 'lucide-react';
import { tenantsApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface TenantRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  licenseStartsAt?: string | null;
  licenseEndsAt?: string | null;
  _count?: { users: number };
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', { timeZone: 'UTC' });
}

function toDateInput(value?: string | null) {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 10);
}

export default function AdminClientsPage() {
  const router = useRouter();
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const today = new Date();
  const nextYear = new Date(today);
  nextYear.setFullYear(today.getFullYear() + 1);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    adminUsername: '',
    adminPassword: '',
    licenseStartsAt: toDateInput(today.toISOString()),
    licenseEndsAt: toDateInput(nextYear.toISOString()),
  });

  async function load() {
    setLoading(true);
    try {
      setTenants(await tenantsApi.getAll());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load clients');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    try {
      await tenantsApi.create(form);
      toast.success('Client created');
      setForm({
        name: '',
        slug: '',
        adminUsername: '',
        adminPassword: '',
        licenseStartsAt: toDateInput(today.toISOString()),
        licenseEndsAt: toDateInput(nextYear.toISOString()),
      });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create client');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-[#000820]">Clients</h1>
        <p className="text-sm text-[#487898] mt-1">Create clients, set license dates, and open a client to edit its configuration.</p>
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
            <label className="text-xs font-semibold text-[#487898]">
              License start
              <input className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" type="date" value={form.licenseStartsAt} onChange={(e) => setForm({ ...form, licenseStartsAt: e.target.value })} required />
            </label>
            <label className="text-xs font-semibold text-[#487898]">
              License end
              <input className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" type="date" value={form.licenseEndsAt} onChange={(e) => setForm({ ...form, licenseEndsAt: e.target.value })} required />
            </label>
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
            onClick={() => router.push(`/admin/clients/${tenant.id}`)}
            className="text-left bg-white border border-[#D0DCE6] rounded-xl p-4 hover:border-[#B9EB32] transition-colors"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#F4FCE3] flex items-center justify-center">
                  <Building2 className="w-5 h-5 text-[#000820]" />
                </div>
                <div>
                  <p className="font-bold text-[#000820]">{tenant.name}</p>
                  <p className="text-xs text-[#487898]">
                    {tenant.slug} · {tenant._count?.users ?? 0} users · {formatDate(tenant.licenseStartsAt)} → {formatDate(tenant.licenseEndsAt)}
                  </p>
                </div>
              </div>
              <span className={`text-xs font-bold uppercase tracking-wide ${tenant.status === 'active' ? 'text-emerald-600' : 'text-red-500'}`}>
                {tenant.status}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
