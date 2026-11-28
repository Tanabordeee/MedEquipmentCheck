'use client';

import { Check, CircleHelp, Info, RotateCcw, Trash2, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { api, onSessionExpired } from '@/lib/api';
import { spring } from '@/lib/motion';
import type { Account, Form, Signature } from '@/lib/types';
import { AuthScreen } from './AuthScreen';
import { Dialog, DialogActions } from './Overlay';
import { Button, Spinner } from './ui';

type ToastOptions = {
  tone?: 'ok' | 'bad' | 'info';
  action?: { label: string; run: () => void };
};
type Toast = ToastOptions & { id: number; message: string };
type ConfirmOptions = {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  icon?: LucideIcon;
};

type AppValue = {
  forms: Form[];
  refreshForms: () => Promise<void>;
  signatures: Signature[];
  refreshSignatures: () => Promise<void>;
  toast: (message: string, options?: ToastOptions) => void;
  /** แสดงข้อความจาก error ที่จับได้ */
  fail: (error: unknown) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  /** ผู้ใช้ที่เข้าสู่ระบบ */
  user: Account | null;
  logout: () => Promise<void>;
};

const AppContext = createContext<AppValue | null>(null);

const TOAST_ICONS = {
  ok: { icon: Check, className: 'bg-ok-bright text-ink' },
  bad: { icon: TriangleAlert, className: 'bg-bad-bright text-ink' },
  info: { icon: Info, className: 'bg-accent-bright text-ink' },
};

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp ต้องอยู่ใน Providers');
  return value;
}

export function Providers({ children }: { children: ReactNode }) {
  const isConnectionPage = usePathname() === '/connect';
  const [forms, setForms] = useState<Form[] | null>(null);
  const [user, setUser] = useState<Account | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [signatures, setSignatures] = useState<Signature[]>([]);
  const [loadError, setLoadError] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [question, setQuestion] = useState<
    (ConfirmOptions & { resolve: (answer: boolean) => void }) | null
  >(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, options: ToastOptions = {}) => {
      const id = nextId.current++;
      setToasts((list) => [...list.filter((t) => t.message !== message), { id, message, ...options }]);
      const life = options.action ? 7000 : options.tone === 'bad' ? 6000 : 3000;
      setTimeout(() => dismiss(id), life);
    },
    [dismiss],
  );

  const fail = useCallback(
    (error: unknown) => {
      toast(error instanceof Error ? error.message : 'เกิดข้อผิดพลาด', { tone: 'bad' });
    },
    [toast],
  );

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => setQuestion({ ...options, resolve })),
    [],
  );

  const refreshForms = useCallback(async () => { setForms(await api.forms()); }, []);

  const refreshSignatures = useCallback(async () => {
    setSignatures(await api.signatures());
  }, []);

  const leave = useCallback(() => {
    setSignedOut(true);
    setUser(null);
    setForms(null);
    setSignatures([]);
    setToasts([]);
    setQuestion(null);
  }, []);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const session = await api.session();
      if (session.required && !session.user) return leave();
      setSignedOut(false);
      setUser(session.user);
      const [nextForms] = await Promise.all([api.forms(), refreshSignatures()]);
      setForms(nextForms);
    } catch (error) {
      setLoadError((error as Error).message);
    }
  }, [refreshSignatures, leave]);

  useEffect(() => {
    onSessionExpired(leave);
    void load();
  }, [load, leave]);

  const logout = useCallback(async () => {
    try {
      await api.logout();
      leave();
    } catch (error) {
      fail(error);
    }
  }, [leave, fail]);

  const value = useMemo(
    () => ({ forms: forms ?? [], refreshForms, signatures, refreshSignatures, toast, fail, confirm, user, logout }),
    [forms, refreshForms, signatures, refreshSignatures, toast, fail, confirm, user, logout],
  );

  const answer = (result: boolean) => {
    question?.resolve(result);
    setQuestion(null);
  };

  return (
    <MotionConfig reducedMotion="user" transition={spring}>
      <AppContext.Provider value={value}>
        {isConnectionPage ? children : signedOut ? (
          <AuthScreen onDone={() => void load()} />
        ) : forms ? (
          children
        ) : (
          <div className="grid min-h-dvh place-items-center p-6 text-center">
            {loadError ? (
              <div className="flex flex-col items-center gap-6">
                <span className="grid size-20 place-items-center rounded-full bg-bad/10 text-bad">
                  <WifiOff className="size-8" aria-hidden />
                </span>
                <p className="max-w-xs font-semibold text-balance">{loadError}</p>
                <Button variant="primary" onClick={() => void load()}>
                  <RotateCcw className="size-4" aria-hidden /> ลองใหม่
                </Button>
              </div>
            ) : (
              <Spinner label="กำลังเปิดโปรแกรม" />
            )}
          </div>
        )}

        <Dialog
          alert
          open={!!question}
          onClose={() => answer(false)}
          title={question?.title ?? ''}
          icon={question?.icon ?? (question?.danger ? Trash2 : CircleHelp)}
          tone={question?.danger ? 'bad' : 'accent'}
        >
          <p className="text-center text-[15px] text-balance text-muted">{question?.message}</p>
          <DialogActions alert>
            <Button onClick={() => answer(false)}>ยกเลิก</Button>
            <Button variant={question?.danger ? 'danger' : 'primary'} onClick={() => answer(true)}>
              {question?.confirm}
            </Button>
          </DialogActions>
        </Dialog>

        <div
          className="pointer-events-none fixed inset-x-0 top-4 z-[700] flex flex-col items-center gap-3 px-4"
          role="status"
          aria-live="polite"
        >
          <AnimatePresence>
            {toasts.map((t) => {
              const { icon: Icon, className } = TOAST_ICONS[t.tone ?? 'ok'];
              return (
                <motion.div
                  key={t.id}
                  layout
                  initial={{ opacity: 0, y: -32, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -24, scale: 0.94 }}
                  style={{ borderRadius: 30 }}
                  className="pointer-events-auto flex max-w-xl items-center gap-3 bg-ink py-2.5 pr-3 pl-2.5 text-sm font-medium text-on-ink shadow-float"
                >
                  <span className={`grid size-9 shrink-0 place-items-center rounded-full ${className}`}>
                    <Icon className="size-4.5" strokeWidth={2.6} aria-hidden />
                  </span>
                  <span className="pr-2">{t.message}</span>
                  {t.action && (
                    <button
                      className="press min-h-9 shrink-0 rounded-full bg-on-ink-soft px-4 font-semibold"
                      onClick={() => {
                        dismiss(t.id);
                        t.action?.run();
                      }}
                    >
                      {t.action.label}
                    </button>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </AppContext.Provider>
    </MotionConfig>
  );
}
