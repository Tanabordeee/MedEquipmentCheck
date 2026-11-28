'use client';

import { Download, Eye, History, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/thai';
import type { RecordSummary, Version } from '@/lib/types';
import { Sheet } from '../Overlay';
import { useApp } from '../Providers';
import { StatBadges } from '../StatBadges';
import { Badge, IconButton, Spinner } from '../ui';

export function VersionsSheet({
  open,
  onClose,
  record,
  onView,
  onRestore,
  onExport,
}: {
  open: boolean;
  onClose: () => void;
  record: RecordSummary | null;
  onView: (version: number) => void;
  /** ไม่ส่งมา = กู้คืนไม่ได้ (เช่น อยู่ในถังขยะ) */
  onRestore?: (version: number) => void;
  onExport: (version: number) => void;
}) {
  const { fail } = useApp();
  const [versions, setVersions] = useState<Version[] | null>(null);
  const id = record?.id;
  const latest = record?.version;

  useEffect(() => {
    if (!open || !id) return;
    setVersions(null);
    api.versions(id).then(setVersions).catch(fail);
  }, [open, id, latest, fail]);

  return (
    <Sheet open={open} onClose={onClose} title="ประวัติ" icon={History}>
      {!versions && <Spinner />}
      <ol className="space-y-4">
        {versions?.map((v) => (
          <li
            key={v.version}
            className={`rounded-3xl border p-5 ${v.version === latest ? 'border-ink' : 'border-line'}`}
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-[17px] font-bold">เวอร์ชัน {v.version}</p>
              {v.version === latest && <Badge tone="accent">ล่าสุด</Badge>}
            </div>
            <p className="mt-1 text-[13px] text-muted">{formatDateTime(v.createdAt)}</p>
            {v.comment && <p className="text-[13px] text-muted">{v.comment}</p>}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <StatBadges stats={v.stats} />
              <div className="ml-auto flex gap-2">
                <IconButton label="ดู" tipSide="top" className="bg-fill" onClick={() => onView(v.version)}>
                  <Eye className="size-4.5" aria-hidden />
                </IconButton>
                {onRestore && v.version !== latest && (
                  <IconButton label="กู้คืน" tipSide="top" className="bg-fill" onClick={() => onRestore(v.version)}>
                    <RotateCcw className="size-4.5" aria-hidden />
                  </IconButton>
                )}
                <IconButton label="Export" tipSide="top" className="bg-fill" onClick={() => onExport(v.version)}>
                  <Download className="size-4.5" aria-hidden />
                </IconButton>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
