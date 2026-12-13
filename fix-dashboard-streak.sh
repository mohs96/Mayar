#!/bin/bash
sed -i 's/import { masteryService, TopicMastery } from '\''..\/..\/services\/masteryService'\'';/import { masteryService, TopicMastery } from '\''..\/..\/services\/masteryService'\'';\nimport { streakService } from '\''..\/..\/services\/streakService'\'';/g' src/pages/student/StudentDashboard.tsx

sed -i 's/const \[dailyPlan, setDailyPlan\] = useState<any>(null);/const \[dailyPlan, setDailyPlan\] = useState<any>(null);\n  const \[streak, setStreak\] = useState<{currentStreak: number, longestStreak: number}>({currentStreak: 0, longestStreak: 0});/g' src/pages/student/StudentDashboard.tsx

sed -i 's/masteryService.calculateTopicMastery(user.uid)/masteryService.calculateTopicMastery(user.uid),\n          streakService.calculateStreak(user.uid)/g' src/pages/student/StudentDashboard.tsx

sed -i 's/const \[stData, attData, masteries\] = await Promise.all(\[/const \[stData, attData, masteries, streakData\] = await Promise.all(\[/g' src/pages/student/StudentDashboard.tsx

sed -i 's/setTrend(masteryService.getPerformanceTrend(user.uid, masteries));/setTrend(masteryService.getPerformanceTrend(user.uid, masteries));\n        setStreak(streakData);/g' src/pages/student/StudentDashboard.tsx

sed -i 's/<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">/<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">/g' src/pages/student/StudentDashboard.tsx

sed -i 's/<\/div>\n\n      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">/<\/div>\n      <Card>\n        <CardContent className="p-6 flex items-center gap-4">\n          <div className="h-12 w-12 rounded-xl bg-orange-100 flex items-center justify-center text-orange-500">\n            <Flame className="w-6 h-6" \/>\n          <\/div>\n          <div>\n            <p className="text-sm font-medium text-slate-500">سلسلة الأيام<\/p>\n            <h3 className="text-2xl font-bold text-slate-900">{streak.currentStreak} 🔥<\/h3>\n          <\/div>\n        <\/CardContent>\n      <\/Card>\n      <\/div>\n\n      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">/g' src/pages/student/StudentDashboard.tsx

sed -i 's/import { Loader2, Target, Award, CheckSquare, Clock, ArrowRight, PlayCircle, Bot, Zap, TrendingUp, TrendingDown, Minus, BookOpen } from '\''lucide-react'\'';/import { Loader2, Target, Award, CheckSquare, Clock, ArrowRight, PlayCircle, Bot, Zap, TrendingUp, TrendingDown, Minus, BookOpen, Flame } from '\''lucide-react'\'';/g' src/pages/student/StudentDashboard.tsx
