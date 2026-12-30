'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { tenantsApi } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ConfigurationPage from '@/app/(app)/configuration/page';

interface TenantDetail {
  id: string;
  name: string;
  slug: string;
  status: string;
  licenseStartsAt?: string | null;
  licenseEndsAt?: string | null;
}

function toDateInput(value?: string | null) {
  if (!value) return '';
  return new Date(value).toISOString().slice(0, 10);
}

export default function AdminClientDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { selectTenant } = useAuth();
  const [tenant, setTenant] = useState<TenantDetail | null>(null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    status: 'active',
    licenseStartsAt: '',
    licenseEndsAt: '',
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const row = await tenantsApi.getOne(params.id) as TenantDetail;
        if (cancelled) return;
        setTenant(row);
        setForm({
          name: row.name,
          status: row.status === 'active' ? 'active' : 'inactive',
          licenseStartsAt: toDateInput(row.licenseStartsAt),
          licenseEndsAt: toDateInput(row.licenseEndsAt),
        });
        selectTenant(row.id, row.name);
        queryClient.clear();
        setReady(true);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load client');
        router.replace('/admin/clients');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [params.id, queryClient, router, selectTenant]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!tenant) return;
    setSaving(true);
    try {
      const updated = await tenantsApi.update(tenant.id, form) as TenantDetail;
      setTenant(updated);
      setForm({
        name: updated.name,
        status: updated.status === 'active' ? 'active' : 'inactive',
        licenseStartsAt: toDateInput(updated.licenseStartsAt),
        licenseEndsAt: toDateInput(updated.licenseEndsAt),
      });
      toast.success('Client saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save client');
    } finally {
      setSaving(false);
    }
  }

  if (!ready || !tenant) {
    return <p className="text-sm text-[#487898]">Loading client…</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <button type="button" onClick={() => router.push('/admin/clients')} className="text-sm font-semibold text-[#487898] hover:text-[#000820]">
          ← Back to clients
        </button>
        <h1 className="text-2xl font-black text-[#000820] mt-2">{tenant.name}</h1>
        <p className="text-sm text-[#487898] mt-1">License, status, and configuration for this client. Saved configuration appears in the client portal.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Client info and license</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSave} className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-semibold text-[#487898]">
              Name
              <input className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label className="text-xs font-semibold text-[#487898]">
              Status
              <select className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-[#487898]">
              License start
              <input className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" type="date" value={form.licenseStartsAt} onChange={(e) => setForm({ ...form, licenseStartsAt: e.target.value })} required />
            </label>
            <label className="text-xs font-semibold text-[#487898]">
              License end
              <input className="mt-1 w-full h-10 px-3 rounded-lg border border-[#D0DCE6]" type="date" value={form.licenseEndsAt} onChange={(e) => setForm({ ...form, licenseEndsAt: e.target.value })} required />
            </label>
            <div className="md:col-span-2">
              <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save client'}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <div>
        <h2 className="text-lg font-black text-[#000820] mb-3">Client configuration</h2>
        <ConfigurationPage />
      </div>
    </div>
  );
}
