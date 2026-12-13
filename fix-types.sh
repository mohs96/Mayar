#!/bin/bash
sed -i 's/weakDifficulties: Record<Difficulty, number>; \/\/ difficulty -> error count/weakDifficulties: Record<Difficulty, number>;\n  currentStreak?: number;\n  longestStreak?: number;\n  lastStudyDate?: string;/g' src/types/index.ts
