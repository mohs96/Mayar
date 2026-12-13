#!/bin/bash
sed -i 's/const context = { studentLevel: .سادس إعدادي علمي. };/const context = { studentLevel: "سادس إعدادي علمي" };/g' src/pages/student/StudentAiTutor.tsx
