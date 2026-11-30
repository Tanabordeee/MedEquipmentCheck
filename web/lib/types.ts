export type RowKind = 'item' | 'section' | 'continuation' | 'blank' | 'signer';

export type Row = {
  kind: RowKind;
  label: string;
  cells: string[];
  labelCell?: string;
  /** ลำดับของแถวที่ผู้ใช้เพิ่มเอง */
  extra?: number;
};
export type Column = { day: number; shift?: string };
export type Block = {
  title: string;
  columns: Column[];
  rows: Row[];
  /** รหัสประจำตาราง มีเมื่อลำดับตารางไม่ตรงกับแบบฟอร์มเดิม */
  key?: number;
};
export type FormSheet = { index: number; name: string; blocks: Block[] };
export type Form = {
  hidden?: boolean; icon?: string; custom?: boolean; defaultConfigured?: boolean;
  id: string;
  no: number;
  short: string;
  name: string;
  area: string;
  fileName: string;
  sheets: FormSheet[];
};

/** { "<sheetIndex>!<ref>": "check" | "cross" | "sig:<id>" | "t:<ข้อความ>" } */
export type Cells = Record<string, string>;

export type Stats = {
  checks: number;
  crosses: number;
  signed: number;
  unsigned: number;
  days: number;
};

export type RecordSummary = {
  id: number;
  formId: string;
  month: number;
  year: number;
  label: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  savedAt: string;
  stats: Stats;
};
export type RecordDetail = RecordSummary & { cells: Cells };

export type Version = { version: number; comment: string; createdAt: string; stats: Stats };
export type VersionDetail = Version & { cells: Cells };

export type Signature = {
  ownerId: number | null;
  id: number;
  name: string;
  width: number;
  height: number;
  createdAt: string;
  archived: boolean;
};

export type SignatureMode = 'none' | 'fit' | 'tall';

export type Account = { id: number; name: string };
/** required = ต้องเข้าสู่ระบบ */
export type Session = { required: boolean; user: Account | null };

export type SignatureUse = {
  recordId: number; formId: string; formName: string; month: number; year: number; label: string;
  deletedAt: string | null; latestVersion: number;
  versions: { version: number; locations: { key: string; sheetIndex: number; label: string }[] }[];
};

export type AuditChange = {
  key?: string; label: string; before: unknown; after: unknown; beforeText: string; afterText: string;
};
export type AuditRecord = Pick<RecordSummary, 'id' | 'formId' | 'month' | 'year' | 'label' | 'note' | 'version' | 'deletedAt'>;
export type AuditEntry = {
  id: number; actorId: number | null; actorName: string; action: string;
  entityType: string; entityId: number | null; entityName: string; createdAt: string; available: boolean;
  details: {
    record?: AuditRecord; changes?: AuditChange[];
    affectedVersions?: { version: number; changes: AuditChange[] }[];
    previousVersion?: number; restoredFromVersion?: number; exportedVersion?: number;
    signatureId?: number; signatureName?: string; signatureMode?: SignatureMode;
    signature?: { id: number; name: string; width: number; height: number; archived: boolean };
    request?: { method: string; path: string }; recordIds?: number[]; comment?: string;
    deleted?: number; cutoff?: string; schedule?: string;
    attemptedName?: string; reason?: string;
  };
};
export type AuditPage = {
  retentionMonths?: number; lastCleanupAt?: string | null;
  items: AuditEntry[]; total: number; nextCursor: number | null; startedAt: string;
  actions: { value: string; label: string }[];
};

export type FormDefault = { cells: Cells; revision: number; configured: boolean; name: string; short: string; icon: string };

export type ConnectionStatus = {status: string;publicUrl: string | null;localUrl: string;message: string;updatedAt: string | null;provider?: string | null;note?: string | null};
