#!/bin/bash
cat << 'INNER_EOF' > patch_exam.js
const fs = require('fs');

const examContent = fs.readFileSync('src/services/examService.ts', 'utf8');

const updatedExam = examContent.replace(/async submitAttempt\([^]*?return \{ \.\.\.attempt, \.\.\.attemptUpdates \} as any;\n  \}/m, 
`async submitAttempt(attemptId: string): Promise<Attempt> {
    const attempt = await this.getAttempt(attemptId);
    if (!attempt) throw new Error('محاولة غير موجودة.');
    if (attempt.status !== 'in_progress') return attempt; // Already submitted
    
    // Fetch answers to send to the backend
    const answers = await this.getAttemptAnswers(attemptId);
    
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const token = await auth.currentUser?.getIdToken();
    
    if (!token) throw new Error('يرجى تسجيل الدخول أولاً');
    
    const response = await fetch(\`/api/grading/exams/\${attemptId}/submit\`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': \`Bearer \${token}\`
      },
      body: JSON.stringify({ answers })
    });
    
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'حدث خطأ أثناء تصحيح الامتحان');
    }
    
    return data.attempt as Attempt;
  }`);

fs.writeFileSync('src/services/examService.ts', updatedExam);
INNER_EOF
node patch_exam.js
