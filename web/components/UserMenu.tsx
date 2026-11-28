'use client';

import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { Popover } from './Popover';
import { useApp } from './Providers';
import { Button } from './ui';

/** ปุ่มชื่อผู้ใช้บนแถบบน แสดงเฉพาะเมื่อต้องเข้าสู่ระบบ */
export function UserMenu() {
  const { user, logout } = useApp();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!user) return null;
  // ข้ามสระหน้าของภาษาไทย เช่น ชื่อ เอก ใช้ตัว อ
  const initial = (/[ก-ฮa-z0-9]/i.exec(user.name)?.[0] ?? Array.from(user.name)[0] ?? '').toUpperCase();

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        aria-label={`บัญชี ${user.name}`}
        onClick={(event) => setAnchor(event.currentTarget)}
        className="user-avatar press grid size-11 shrink-0 place-items-center rounded-full bg-ink text-base font-bold text-on-ink"
      >
        {initial}
      </button>
      {anchor && (
        <Popover anchor={anchor} label="บัญชี" width={264} onClose={() => setAnchor(null)}>
          <div className="space-y-4 p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-fill text-lg font-bold">
                {initial}
              </span>
              <p className="min-w-0 truncate font-bold">{user.name}</p>
            </div>
            <Button className="min-h-12 w-full" onClick={() => void logout()}>
              <LogOut className="size-4.5" aria-hidden /> ออกจากระบบ
            </Button>
          </div>
        </Popover>
      )}
    </>
  );
}
