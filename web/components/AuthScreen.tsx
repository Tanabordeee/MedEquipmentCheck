'use client';

import { ArrowRight, Eye, EyeOff, KeyRound, LoaderCircle, Lock, LogIn, TriangleAlert, User, UserPlus } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import type { Account } from '@/lib/types';
import { IconButton, Segmented, inputClass } from './ui';

type Mode = 'login' | 'register';

const MIN_PASSWORD = 6;
const field = `${inputClass} !min-h-14 !rounded-full !border-transparent !bg-fill !pl-14 !text-base focus:!bg-surface focus:!border-line`;
const icon = 'pointer-events-none absolute top-1/2 left-5 size-5 -translate-y-1/2 text-muted';

/** หน้าเข้าสู่ระบบและสมัครบัญชี ใช้ชื่อกับรหัสเท่านั้น */
export function AuthScreen({ onDone }: { onDone: (user: Account) => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const register = mode === 'register';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (register && password.length < MIN_PASSWORD) {
      return setError(`รหัสต้องมีอย่างน้อย ${MIN_PASSWORD} ตัว`);
    }
    setBusy(true);
    setError('');
    try {
      const result = await (register ? api.register : api.login)({ name, password, code });
      if (result.user) onDone(result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-[40px] border border-line px-6 py-10 shadow-card sm:px-10 sm:py-12"
      >
        <header className="mb-8 flex flex-col items-center gap-5 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={72} height={72} className="size-18" />
          <h1 className="text-2xl leading-snug font-bold">ใบตรวจเครื่องมือแพทย์</h1>
          <Segmented
            label="เข้าสู่ระบบหรือสมัคร"
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError('');
            }}
            options={[
              { value: 'login', label: 'เข้าสู่ระบบ', icon: LogIn },
              { value: 'register', label: 'สมัคร', icon: UserPlus },
            ]}
          />
        </header>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="relative">
            <User className={icon} aria-hidden />
            <input
              className={field}
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoFocus
              maxLength={40}
              aria-label="ชื่อ"
              placeholder="ชื่อ"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
            />
          </div>
          <div className="relative">
            <Lock className={icon} aria-hidden />
            <input
              className={`${field} !pr-16`}
              name="password"
              type={visible ? 'text' : 'password'}
              autoComplete={register ? 'new-password' : 'current-password'}
              autoCapitalize="none"
              maxLength={128}
              aria-label="รหัส"
              placeholder={register ? `รหัส อย่างน้อย ${MIN_PASSWORD} ตัว` : 'รหัส'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError('');
              }}
            />
            <IconButton
              label={visible ? 'ซ่อนรหัส' : 'แสดงรหัส'}
              tip={false}
              className="absolute top-1.5 right-2 text-muted"
              onClick={() => setVisible((v) => !v)}
            >
              {visible ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
            </IconButton>
          </div>

          {register && (
            <div className="relative">
              <KeyRound className={icon} aria-hidden />
              <input
                className={field}
                name="invite"
                autoComplete="off"
                autoCapitalize="none"
                maxLength={128}
                aria-label="รหัสเชิญ"
                placeholder="รหัสเชิญ ถ้ามี"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError('');
                }}
              />
            </div>
          )}

          {error && (
            <p role="alert" className="flex items-center gap-3 rounded-3xl bg-bad/10 px-5 py-3 text-sm font-semibold text-bad">
              <TriangleAlert className="size-5 shrink-0" aria-hidden />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !name.trim() || !password}
            className="press mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-full primary-button text-base font-bold text-on-ink disabled:opacity-40"
          >
            {register ? 'สมัครและเข้าใช้' : 'เข้าสู่ระบบ'}
            {busy ? (
              <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" aria-hidden />
            ) : (
              <ArrowRight className="size-5" aria-hidden />
            )}
          </button>
        </form>
      </motion.div>
    </main>
  );
}
