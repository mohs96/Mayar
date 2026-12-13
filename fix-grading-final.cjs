const fs = require('fs');
let content = fs.readFileSync('server/routes/grading.ts', 'utf8');

// Find start of assignment submission
const idx = content.indexOf("gradingRouter.post('/assignments/:attemptId/submit'");
const endIdx = content.indexOf("gradingRouter.get('/exams/:examId/questions'");

if (idx !== -1 && endIdx !== -1) {
  let part1 = content.substring(0, idx);
  // Actually, we need to backtrack to the // Fetch exam questions comment
  let endIdxReal = content.lastIndexOf("// Fetch exam questions securely", endIdx);
  let part2 = content.substring(endIdxReal);
  
  let newAssignment = `gradingRouter.post('/assignments/:attemptId/submit', authenticate, async (req, res) => {
  if (!adminDb) {
    return res.status(503).json({ error: 'Firebase Admin DB is not initialized. ' + getAdminInitError() });
  }

  try {
    const { attemptId } = req.params;
    const { answers } = req.body;
    const uid = (req as any).user.uid;

    if (!Array.isArray(answers)) {
      return res.status(400).json({ error: 'Invalid answers format' });
    }

    const attemptRef = adminDb.collection('assignmentAttempts').doc(attemptId);
    const attemptDoc = await attemptRef.get();

    if (!attemptDoc.exists) {
      return res.status(404).json({ error: 'Attempt not found' });
    }

    const attempt = attemptDoc.data()!;

    if (attempt.studentId !== uid) {
      return res.status(403).json({ error: 'Permission denied. Attempt does not belong to user.' });
    }

    if (attempt.status !== 'in_progress') {
      return res.status(400).json({ error: 'Attempt is already submitted or graded.' });
    }

    const assignmentDoc = await adminDb.collection('assignments').doc(attempt.assignmentId).get();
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

      if (!ans || (!ans.selectedAnswer && !ans.textAnswer)) {
        skipped++;
      } else {
        if (q.questionType === 'mcq' || q.questionType === 'true_false') {
          if (Array.isArray(q.correctAnswer)) {
            isCorrect = q.correctAnswer.includes(ans.selectedAnswer);
          } else {
            isCorrect = String(ans.selectedAnswer).trim().toLowerCase() === String(q.correctAnswer).trim().toLowerCase();
          }
        } else if (q.questionType === 'short_answer') {
          if (Array.isArray(q.correctAnswer)) {
             isCorrect = q.correctAnswer.some(a => String(a).trim().toLowerCase() === String(ans.textAnswer).trim().toLowerCase());
          } else {
             isCorrect = String(ans.textAnswer).trim().toLowerCase() === String(q.correctAnswer).trim().toLowerCase();
          }
        } else {
           isCorrect = false;
        }

        if (isCorrect) {
          correct++;
          questionEarned = marksPerQuestion;
        } else {
          wrong++;
        }
      }
      earnedMarks += questionEarned;
    }

    const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const passed = percentage >= (attempt.passingScore || 50);

    const updateData = {
      status: 'submitted',
      submittedAt: new Date(),
      correctAnswers: correct,
      wrongAnswers: wrong,
      skippedQuestions: skipped,
      earnedMarks,
      percentage,
      passed
    };

    const batch = adminDb.batch();
    batch.update(attemptRef, updateData);

    for (const ans of answers) {
      const saRef = adminDb.collection('studentAnswers').doc(\`\${attemptId}_\${ans.questionId}\`);
      batch.set(saRef, {
        attemptId,
        studentId: uid,
        questionId: ans.questionId,
        selectedAnswer: ans.selectedAnswer || null,
        textAnswer: ans.textAnswer || null,
        createdAt: new Date()
      });
    }

    await batch.commit();

    return res.json({ success: true, attempt: { ...attempt, ...updateData } });

  } catch (error: any) {
    console.error('Error grading assignment:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});\n\n`;

  fs.writeFileSync('server/routes/grading.ts', part1 + newAssignment + part2);
} else {
  console.log("Could not find markers.");
}
