'use client';

import { FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { platformUsersApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';

interface PlatformUser {
  id: number;
  username: string;
  role: string;
  isActive: boolean;
  createdAt: string;
}

export default function AdminUsersPage() {
  const { user } = useAuth();
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ username: '', password: '' });
  const [editing, setEditing] = useState<{ id: number; username: string; password: string } | null>(null);

  async function load() {
    setLoading(true);
    try {
      setUsers(await platformUsersApi.getAll());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load users');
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
      await platformUsersApi.create(form);
      toast.success('Admin user created');
      setForm({ username: '', password: '' });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create user');
    }
  }

  async function startEdit(row: PlatformUser) {
    try {
      const detail = await platformUsersApi.getOne(row.id);
      setEditing({ id: row.id, username: detail.username, password: detail.password ?? '' });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load user');
    }
  }

  async function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      await platformUsersApi.update(editing.id, {
        username: editing.username,
        ...(editing.password ? { password: editing.password } : {}),
      });
      toast.success('Admin user updated');
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update user');
    }
  }

  async function toggleActive(row: PlatformUser) {
    try {
      await platformUsersApi.update(row.id, { isActive: !row.isActive });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update user');
    }
  }

  async function remove(row: PlatformUser) {
    try {
      await platformUsersApi.remove(row.id);
      toast.success('Admin user removed');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove user');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-[#000820]">Admin users</h1>
        <p className="text-sm text-[#487898] mt-1">These users can sign in only at the admin portal.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add admin user</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="grid gap-3 md:grid-cols-3">
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Password" type="password" minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <Button type="submit">Create user</Button>
          </form>
        </CardContent>
      </Card>

      {editing && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Edit admin user</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleEdit} className="grid gap-3 md:grid-cols-3">
              <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Username" value={editing.username} onChange={(e) => setEditing({ ...editing, username: e.target.value })} required />
              <input className="h-10 px-3 rounded-lg border border-[#D0DCE6]" placeholder="Password" type="password" minLength={6} value={editing.password} onChange={(e) => setEditing({ ...editing, password: e.target.value })} />
              <div className="flex gap-2">
                <Button type="submit">Save</Button>
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="bg-white border border-[#D0DCE6] rounded-xl overflow-hidden">
        {loading && <p className="p-4 text-sm text-[#487898]">Loading users…</p>}
        {users.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#EEF3F7] last:border-0">
            <div>
              <p className="font-bold text-[#000820]">{row.username}</p>
              <p className="text-xs text-[#487898]">{row.isActive ? 'Active' : 'Inactive'}</p>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => startEdit(row)}>
                Edit
              </Button>
              <Button type="button" variant="outline" onClick={() => toggleActive(row)} disabled={row.id === user?.id}>
                {row.isActive ? 'Deactivate' : 'Activate'}
              </Button>
              <Button type="button" variant="outline" onClick={() => remove(row)} disabled={row.username === 'platform' || row.id === user?.id}>
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
