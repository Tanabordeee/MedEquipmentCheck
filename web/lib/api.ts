import type {
  Account,
  AuditPage,
  Cells,
  ConnectionStatus,
  Form,
  FormDefault,
  RecordDetail,
  RecordSummary,
  Session,
  Signature,
  SignatureMode,
  SignatureUse,
  Version,
  VersionDetail,
} from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

const OFFLINE = 'ติดต่อโปรแกรมไม่ได้ ตรวจสอบว่าหน้าต่างโปรแกรมยังเปิดอยู่';

let sessionExpired = () => {};

/** แจ้งเมื่อคำขอถูกปฏิเสธเพราะยังไม่ได้เข้าสู่ระบบ */
export const onSessionExpired = (handler: () => void) => {
  sessionExpired = handler;
};

async function send(url: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new ApiError(OFFLINE, 0);
  }
  if (!response.ok) {
    if (response.status === 401 && !url.startsWith('/api/auth/')) sessionExpired();
    const body = await response.json().catch(() => null);
    throw new ApiError(body?.error ?? OFFLINE, response.status);
  }
  return response;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await send(url, {
    method,
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.status === 204 ? (undefined as T) : response.json();
}

type Query = Record<string, string | number | undefined>;

const queryString = (query: Query) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params.toString();
};

export type RecordInput = {
  formId: string;
  month: number;
  year: number;
  label: string;
  note: string;
};

type Credentials = { name: string; password: string; code?: string };

export const api = {
  session: () => request<Session>('GET', '/api/auth/me'),
  login: (input: Credentials) => request<Session>('POST', '/api/auth/login', input),
  register: (input: Credentials) => request<Session>('POST', '/api/auth/register', input),
  logout: () => request<Session>('POST', '/api/auth/logout', {}),

  audit: (query: Query = {}) => request<AuditPage>('GET', `/api/audit?${queryString(query)}`),
  users: () => request<Account[]>('GET', '/api/users'),
  connection: () => request<ConnectionStatus>('GET', '/api/connection'),
  deleteForm: (id: string) => request<void>('DELETE', `/api/forms/${id}`),
  destroyForm: (id: string) => request<void>('DELETE', `/api/forms/${id}/permanent`),
  restoreForm: (id: string) => request<void>('POST', `/api/forms/${id}/restore`, {}),
  createForm: (input: { name: string; short: string; icon: string }) => request<Form>('POST', '/api/forms', input),
  formDefault: (id: string) => request<FormDefault>('GET', `/api/forms/${id}/default`),
  saveFormDefault: (id: string, input: Omit<FormDefault, 'revision' | 'configured'> & { baseRevision: number }) => request<FormDefault>('PUT', `/api/forms/${id}/default`, input),
  ensureRecord: (id: string, period: {month: number; year: number}) => request<RecordSummary>('POST', `/api/forms/${id}/records/ensure`, period),
  forms: () => request<Form[]>('GET', '/api/forms'),

  records: (query: Query) => request<RecordSummary[]>('GET', `/api/records?${queryString(query)}`),
  record: (id: number) => request<RecordDetail>('GET', `/api/records/${id}`),
  createRecord: (input: RecordInput) => request<RecordSummary>('POST', '/api/records', input),
  updateRecord: (id: number, changes: Partial<RecordInput>) =>
    request<RecordSummary>('PATCH', `/api/records/${id}`, changes),
  saveCells: (id: number, cells: Cells, baseVersion: number) =>
    request<RecordDetail & { created: boolean }>('PUT', `/api/records/${id}/cells`, {
      cells,
      baseVersion,
    }),
  trashRecord: (id: number) => request<RecordSummary>('DELETE', `/api/records/${id}`),
  untrashRecord: (id: number) => request<RecordSummary>('POST', `/api/records/${id}/untrash`, {}),
  destroyRecord: (id: number) => request<void>('DELETE', `/api/records/${id}?permanent=1`),

  versions: (id: number) => request<Version[]>('GET', `/api/records/${id}/versions`),
  version: (id: number, version: number) =>
    request<VersionDetail>('GET', `/api/records/${id}/versions/${version}`),
  restoreVersion: (id: number, version: number) =>
    request<RecordDetail>('POST', `/api/records/${id}/versions/${version}/restore`, {}),

  signatures: () => request<Signature[]>('GET', '/api/signatures'),
  addSignature: (input: { name: string; image: string; imageVertical: string }) =>
    request<Signature>('POST', '/api/signatures', input),
  signatureUses: (id: number) => request<SignatureUse[]>('GET', `/api/signatures/${id}/uses`),
  removeSignatureUses: (id: number, recordId: number) => request<{ versions: number; cells: number }>('DELETE', `/api/signatures/${id}/uses/${recordId}`),
  destroySignature: (id: number) => request<void>('DELETE', `/api/signatures/${id}`),
  updateSignature: (id: number, changes: { name?: string; archived?: boolean }) =>
    request<Signature>('PATCH', `/api/signatures/${id}`, changes),
};

export const signatureImage = (id: number) => `/api/signatures/${id}/image`;

export const exportUrl = {
  record: (id: number, signature: SignatureMode, version?: number) =>
    `/api/records/${id}/export?${queryString({ signature, version })}`,
  many: (query: Query, signature: SignatureMode) =>
    `/api/export?${queryString({ ...query, signature })}`,
};

/** ดาวน์โหลดผ่าน fetch เพื่อให้แสดงข้อความผิดพลาดในหน้าเว็บได้ คืนชื่อไฟล์ */
export async function download(url: string): Promise<string> {
  const response = await send(url);
  const disposition = response.headers.get('content-disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1];
  const name = encoded ? decodeURIComponent(encoded) : 'export';
  const href = URL.createObjectURL(await response.blob());
  const anchor = Object.assign(document.createElement('a'), { href, download: name });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
  return name;
}
