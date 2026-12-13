#!/bin/bash
sed -i 's/{ icon: Bot, label: '\''المعلم الذكي'\'', path: '\''\/student\/ai-tutor'\'' },/{ icon: Bot, label: '\''المعلم الذكي'\'', path: '\''\/student\/ai-tutor'\'' },\n    { icon: BookOpen, label: '\''خطتي الدراسية'\'', path: '\''\/student\/study-plan'\'' },\n    { icon: Trophy, label: '\''الإنجازات'\'', path: '\''\/student\/achievements'\'' },/g' src/layouts/StudentLayout.tsx

sed -i 's/import { BookOpen, Home, CheckSquare, Bell, User as UserIcon, LogOut, Database, Calendar as CalendarIcon, Bot } from '\''lucide-react'\'';/import { BookOpen, Home, CheckSquare, Bell, User as UserIcon, LogOut, Database, Calendar as CalendarIcon, Bot, Trophy } from '\''lucide-react'\'';/g' src/layouts/StudentLayout.tsx
