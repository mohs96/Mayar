const fs = require('fs');

let examContent = fs.readFileSync('src/services/examService.ts', 'utf8');

examContent = examContent.replace(/async getExamQuestions\([^]*?return results\.sort\([^]*?\);\n  \},/m,
`async getExamQuestions(examId: string): Promise<{ examQuestion: ExamQuestion, question: Question }[]> {
    const { getAuth } = await import('firebase/auth');
    const auth = getAuth();
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('يرجى تسجيل الدخول أولاً');
    
    const response = await fetch(\`/api/grading/exams/\${examId}/questions\`, {
      headers: { 'Authorization': \`Bearer \${token}\` }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'فشل تحميل الأسئلة');
    return data;
  },`);

fs.writeFileSync('src/services/examService.ts', examContent);
