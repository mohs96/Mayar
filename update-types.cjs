const fs = require('fs');
const file = 'src/types/index.ts';
let code = fs.readFileSync(file, 'utf8');

// Update Student
code = code.replace(
  /export interface Student extends BaseUser \{[\s\S]*?\}/,
  `export type StudentStatus = 'pending' | 'active' | 'suspended' | 'expired' | 'graduated' | 'archived';

export interface Student extends BaseUser {
  studentCode: string;
  phone?: string;
  grade?: string;
  className?: string;
  school?: string;
  section?: string;
  branch?: 'scientific' | 'literary' | string;
  academicYear?: string;
  groupId?: string;
  status: StudentStatus;
  isActive: boolean;
  activatedAt?: string;
  lastLoginAt?: string;
}`
);

// Update StudentCode
code = code.replace(
  /export type CodeStatus = 'available' | 'activated' | 'disabled';\s*export interface StudentCode \{[\s\S]*?\}/,
  `export type CodeStatus = 'unused' | 'active' | 'used' | 'suspended' | 'expired' | 'revoked';

export interface StudentCode {
  id: string; // Document ID
  code: string;
  studentId?: string; // Set when activated
  uid?: string;
  status: CodeStatus;
  academicYear?: string;
  groupId?: string;
  createdBy?: string;
  createdAt: string;
  activatedAt?: string;
  expiresAt?: string;
  notes?: string;
  updatedAt: string;
}`
);

// Add missing collections
code += `

export interface StudentGroup {
  id: string;
  name: string;
  description?: string;
  academicYear?: string;
  school?: string;
  branch?: string;
  section?: string;
  teacherId?: string;
  status: 'active' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export type ImportStatus = 'in_progress' | 'completed' | 'failed' | 'partial';

export interface StudentImportLog {
  id: string;
  source: 'google_sheets' | 'csv' | 'excel';
  fileName?: string;
  sheetId?: string;
  importedBy: string;
  startedAt: string;
  completedAt?: string;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  status: ImportStatus;
  errors?: any[];
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: any;
  createdAt: string;
}
`;

fs.writeFileSync(file, code);
