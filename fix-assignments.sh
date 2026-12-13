#!/bin/bash

# 1. Update AdminAssignmentBuilder.tsx
sed -i 's/q.text/q.questionText/g' src/pages/admin/AdminAssignmentBuilder.tsx
sed -i 's/q.type/q.questionType/g' src/pages/admin/AdminAssignmentBuilder.tsx

# 2. Update TeacherDashboard.tsx
sed -i 's/user?.name/(user as any)?.name/g' src/pages/admin/TeacherDashboard.tsx

