import { collection, query, where, getDocs, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase/config';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  conditionType: 'questions' | 'exams' | 'streak' | 'mastery';
  conditionValue: number;
}

export interface StudentAchievement {
  id?: string;
  studentId: string;
  achievementId: string;
  earnedAt: any;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_step', title: 'البداية', description: 'أكمل أول درس أو حل أول سؤال', icon: 'Rocket', conditionType: 'questions', conditionValue: 1 },
  { id: 'q_10', title: 'أول 10', description: 'حل 10 أسئلة بشكل صحيح', icon: 'Target', conditionType: 'questions', conditionValue: 10 },
  { id: 'q_50', title: '50 سؤال', description: 'حل 50 سؤالاً بشكل صحيح', icon: 'Star', conditionType: 'questions', conditionValue: 50 },
  { id: 'q_100', title: '100 سؤال', description: 'حل 100 سؤال بشكل صحيح', icon: 'Trophy', conditionType: 'questions', conditionValue: 100 },
  { id: 'exam_90', title: 'المتفوق', description: 'حقق 90% أو أكثر في اختبار', icon: 'Medal', conditionType: 'exams', conditionValue: 90 },
  { id: 'streak_3', title: 'سلسلة 3 أيام', description: 'درس لمدة 3 أيام متتالية', icon: 'Flame', conditionType: 'streak', conditionValue: 3 },
  { id: 'streak_7', title: 'سلسلة 7 أيام', description: 'درس لمدة 7 أيام متتالية', icon: 'Flame', conditionType: 'streak', conditionValue: 7 },
];

export const achievementService = {
  async getStudentAchievements(studentId: string): Promise<StudentAchievement[]> {
    const q = query(collection(db, 'studentAchievements'), where('studentId', '==', studentId));
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() } as StudentAchievement));
  },
  
  // Method to check and award achievements should be called after critical actions
  async checkAndAwardAchievements(studentId: string, stats: any): Promise<void> {
     // In a real app, this should be done securely via Cloud Functions or server to prevent tampering.
     // For this preview, we check against stats.
     const earned = await this.getStudentAchievements(studentId);
     const earnedIds = new Set(earned.map(e => e.achievementId));
     
     for (const ach of ACHIEVEMENTS) {
        if (earnedIds.has(ach.id)) continue;
        
        let shouldAward = false;
        
        if (ach.conditionType === 'questions' && stats?.correctAnswers >= ach.conditionValue) {
           shouldAward = true;
        }
        
        if (shouldAward) {
           await addDoc(collection(db, 'studentAchievements'), {
              studentId,
              achievementId: ach.id,
              earnedAt: serverTimestamp()
           });
        }
     }
  }
};
