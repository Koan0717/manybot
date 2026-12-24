'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { Store } from 'lucide-react';
import PageHeader from '@/components/PageHeader';
import RpgShopManager from './RpgShopManager';

/** RPG のサーバーショップ。メンバーが鯖内通貨で買える品物を並べる */
export default function RpgShopAdminPage() {
  const { guild_id: guildId } = useParams<{ guild_id: string }>();
  const [currency, setCurrency] = useState('コイン');

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-16">
      <PageHeader
        icon={Store}
        title="RPG サーバーショップ"
        subtitle={`メンバーが ${currency} で買える品物を並べます`}
        eyebrow="RPG System // Shop"
        tone="cyan"
      />
      <RpgShopManager guildId={guildId} onCurrency={setCurrency} />
    </div>
  );
}
