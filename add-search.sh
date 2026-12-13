#!/bin/bash
sed -i 's/import { StudentProgress } from ".\/pages\/student\/StudentProgress";/import { StudentProgress } from ".\/pages\/student\/StudentProgress";\nimport { StudentSearch } from ".\/pages\/student\/StudentSearch";/g' src/App.tsx

sed -i 's/<Route path="progress" element={<StudentProgress \/>} \/>/<Route path="progress" element={<StudentProgress \/>} \/>\n            <Route path="search" element={<StudentSearch \/>} \/>/g' src/App.tsx

sed -i 's/{ icon: Home, label: '\''الرئيسية'\'', path: '\''\/student'\'' },/{ icon: Home, label: '\''الرئيسية'\'', path: '\''\/student'\'' },\n    { icon: Search, label: '\''البحث الشامل'\'', path: '\''\/student\/search'\'' },/g' src/layouts/StudentLayout.tsx

sed -i 's/import { BookOpen, Home, CheckSquare, Bell, User as UserIcon, LogOut, Database, Calendar as CalendarIcon, Bot, Trophy } from '\''lucide-react'\'';/import { BookOpen, Home, CheckSquare, Bell, User as UserIcon, LogOut, Database, Calendar as CalendarIcon, Bot, Trophy, Search } from '\''lucide-react'\'';/g' src/layouts/StudentLayout.tsx
