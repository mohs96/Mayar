import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { getAuthHeaders, parseJsonResponse } from '../lib/api';
import { StudentGender, UserProfile, UserRole } from '../types';

export interface EditableUserProfileInput {
  displayName: string;
  gender?: StudentGender;
  school?: string;
  className?: string;
  grade?: string;
  studyGoal?: string;
}

const sanitizeText = (value: string | undefined, maxLen: number): string => {
  return String(value || '').trim().slice(0, maxLen);
};

export const userService = {
  async getUserProfile(uid: string): Promise<UserProfile | null> {
    if (!uid) return null;
    const path = `users/${uid}`;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists()) return null;
      return snap.data() as UserProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  },

  async ensureUserProfile(params: {
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
    authProvider?: string;
    role?: UserRole;
  }): Promise<void> {
    const { uid } = params;
    if (!uid) return;
    const path = `users/${uid}`;
    const nowIso = new Date().toISOString();

    try {
      const ref = doc(db, 'users', uid);
      const existingSnap = await getDoc(ref);

      if (!existingSnap.exists()) {
        const initialDoc: UserProfile = {
          uid: sanitizeText(uid, 128),
          email: sanitizeText(params.email, 150),
          displayName: sanitizeText(params.displayName, 120) || 'مستخدم',
          ...(params.photoURL ? { photoURL: sanitizeText(params.photoURL, 500) } : {}),
          ...(params.authProvider ? { authProvider: sanitizeText(params.authProvider, 64) } : {}),
          role: params.role || 'student',
          loginCount: 1,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await setDoc(ref, initialDoc);
        return;
      }

      const updatePayload: Record<string, string> = {
        lastLoginAt: nowIso,
        updatedAt: nowIso,
      };
      if (params.photoURL) {
        updatePayload.photoURL = sanitizeText(params.photoURL, 500);
      }

      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  },

  async updateMyProfile(
    uid: string,
    input: EditableUserProfileInput,
    options?: { syncStudentDoc?: boolean; fallbackEmail?: string; fallbackRole?: UserRole; photoURL?: string }
  ): Promise<EditableUserProfileInput> {
    if (!uid) {
      throw new Error('معرّف المستخدم غير متوفر');
    }

    const displayName = sanitizeText(input.displayName, 120);
    if (!displayName) {
      throw new Error('يرجى إدخال الاسم الكامل');
    }

    const sanitized: EditableUserProfileInput = {
      displayName,
      ...(input.gender === 'male' || input.gender === 'female' ? { gender: input.gender } : {}),
      school: sanitizeText(input.school, 200),
      className: sanitizeText(input.className, 100),
      grade: sanitizeText(input.grade, 80),
      studyGoal: sanitizeText(input.studyGoal, 500),
    };

    const nowIso = new Date().toISOString();
    const userPath = `users/${uid}`;

    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        await updateDoc(userRef, {
          displayName: sanitized.displayName,
          ...(sanitized.gender ? { gender: sanitized.gender } : {}),
          school: sanitized.school || '',
          className: sanitized.className || '',
          grade: sanitized.grade || '',
          studyGoal: sanitized.studyGoal || '',
          updatedAt: nowIso,
        });
      } else {
        const newDoc: UserProfile = {
          uid: sanitizeText(uid, 128),
          email: sanitizeText(options?.fallbackEmail, 150),
          displayName: sanitized.displayName,
          ...(sanitized.gender ? { gender: sanitized.gender } : {}),
          ...(options?.photoURL ? { photoURL: sanitizeText(options.photoURL, 500) } : {}),
          role: options?.fallbackRole || 'student',
          school: sanitized.school || '',
          className: sanitized.className || '',
          grade: sanitized.grade || '',
          studyGoal: sanitized.studyGoal || '',
          loginCount: 1,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await setDoc(userRef, newDoc);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }

    if (options?.syncStudentDoc) {
      const studentPath = `students/${uid}`;
      try {
        const studentRef = doc(db, 'students', uid);
        const studentSnap = await getDoc(studentRef);
        if (studentSnap.exists()) {
          await updateDoc(studentRef, {
            fullName: sanitized.displayName,
            ...(sanitized.gender ? { gender: sanitized.gender } : {}),
            school: sanitized.school || '',
            className: sanitized.className || '',
            grade: sanitized.grade || '',
            updatedAt: nowIso,
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, studentPath);
      }
    }

    return sanitized;
  },

  async saveMyGenderPreference(gender: StudentGender, fullName?: string): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/me/preferences', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ gender, fullName }),
    });
    const data = await parseJsonResponse(res).catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'تعذر حفظ تفضيلات الحساب.');
    }
  },
};
