const fs = require('fs');

let content = fs.readFileSync('src/pages/student/AssignmentPlayer.tsx', 'utf8');

content = content.replace(/if \(aData\.questionIds \&\& aData\.questionIds\.length > 0\) \{[^]*?setQuestions\(qs\);\n      \}/m,
`      if (aData.questionIds && aData.questionIds.length > 0) {
        const { getAuth } = await import('firebase/auth');
        const auth = getAuth();
        const token = await auth.currentUser?.getIdToken();
        if (token) {
          const res = await fetch(\`/api/grading/assignments/\${assignmentId}/questions\`, {
            headers: { 'Authorization': \`Bearer \${token}\` }
          });
          if (res.ok) {
            const qs = await res.json();
            setQuestions(qs);
          } else {
             throw new Error('فشل تحميل الأسئلة');
          }
        }
      }`);

fs.writeFileSync('src/pages/student/AssignmentPlayer.tsx', content);
