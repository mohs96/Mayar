#!/bin/bash
sed -i 's/collection(db, '\''studentQuestionAttempts'\'')/collection(db, '\''questionAttempts'\'')/g' src/services/masteryService.ts
sed -i 's/collection(db, '\''studentQuestionAttempts'\'')/collection(db, '\''questionAttempts'\'')/g' src/services/streakService.ts
sed -i 's/collection(db, '\''studentQuestionAttempts'\'')/collection(db, '\''questionAttempts'\'')/g' src/pages/student/StudentMistakes.tsx

sed -i 's/collection(db, '\''examAttempts'\'')/collection(db, '\''attempts'\'')/g' src/services/streakService.ts
