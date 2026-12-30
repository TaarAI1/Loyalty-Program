'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LegacyClientsRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/admin/clients');
  }, [router]);
  return null;
}
