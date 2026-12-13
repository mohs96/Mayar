const fs = require('fs');

let gradingContent = fs.readFileSync('server/routes/grading.ts', 'utf8');

// Replace assignment grading loop
gradingContent = gradingContent.replace(/const assignQuestionsSnap[^]*?let totalMarks = attempt\.totalMarks \|\| 0;/m,
`    const assignmentDoc = await adminDb.collection('assignments').doc(attempt.assignmentId).get();
    if (!assignmentDoc.exists) return res.status(404).json({ error: 'Assignment not found' });
    const assignment = assignmentDoc.data()!;
    const qIds = assignment.questionIds || [];
      
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let earnedMarks = 0;
    let totalMarks = assignment.totalMarks || 0;
    const marksPerQuestion = totalMarks > 0 && qIds.length > 0 ? totalMarks / qIds.length : 1;

    for (const qId of qIds) {
      const questionDoc = await adminDb.collection('questionBank').doc(qId).get();
      if (!questionDoc.exists) continue;
      
      const q = questionDoc.data()!;
      const ans = answers.find((a: any) => a.questionId === q.id);

      let isCorrect = false;
      let questionEarned = 0;
`);

// Replace assignment fetch questions loop
gradingContent = gradingContent.replace(/const assignQuestionsSnap \= await adminDb\.collection\('assignmentQuestions'\)[^]*?result\.sort\(\(a, b\) => a\.assignmentQuestion\.order - b\.assignmentQuestion\.order\);/m,
`    const assignmentDoc = await adminDb.collection('assignments').doc(assignmentId).get();
    if (!assignmentDoc.exists) return res.status(404).json({ error: 'Assignment not found' });
    
    const qIds = assignmentDoc.data()!.questionIds || [];
    const result = [];

    for (const qId of qIds) {
      const questionDoc = await adminDb.collection('questionBank').doc(qId).get();
      if (!questionDoc.exists) continue;
      
      const q = questionDoc.data()!;
      if (q.status !== 'published') continue;

      delete q.correctAnswer;
      delete q.explanation;

      result.push(q);
    }
`);

fs.writeFileSync('server/routes/grading.ts', gradingContent);
