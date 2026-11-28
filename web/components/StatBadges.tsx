import { BadgeCheck, CalendarCheck, CircleDashed, PenLine, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Stats } from '@/lib/types';
import { Badge } from './ui';

function Stat({
  icon,
  tone,
  tip,
  value,
}: {
  icon: LucideIcon;
  tone?: 'ok' | 'bad' | 'warn';
  tip: string;
  value?: number;
}) {
  return (
    <Badge icon={icon} tone={tone} tip={tip}>
      <span className="sr-only">{tip}</span>
      {value !== undefined && <span aria-hidden>{value}</span>}
    </Badge>
  );
}

export function StatBadges({ stats }: { stats: Stats }) {
  if (!stats.days && !stats.signed) return <Stat icon={CircleDashed} tip="ยังว่าง" />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Stat icon={CalendarCheck} tone="ok" tip={`ตรวจ ${stats.days} วัน`} value={stats.days} />
      {stats.crosses > 0 && (
        <Stat icon={TriangleAlert} tone="bad" tip={`ผิดปกติ ${stats.crosses}`} value={stats.crosses} />
      )}
      {stats.unsigned > 0 ? (
        <Stat icon={PenLine} tone="warn" tip={`ยังไม่เซ็น ${stats.unsigned} ช่อง`} value={stats.unsigned} />
      ) : (
        <Stat icon={BadgeCheck} tip="เซ็นครบ" />
      )}
    </span>
  );
}
