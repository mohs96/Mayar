#!/bin/bash
sed -i 's/const starterPrompts = \[/const starterPrompts = \[\n    "اشرح أبسط",\n    "أعطني تلميح",\n    "حل بالتفصيل",\n    "اختبرني",\n    "أعطني سؤال مشابه",\n    "راجع أخطائي",\n    "ما الذي أدرسه اليوم؟",\n    "ما نقاط ضعفي؟",/g' src/pages/student/StudentAiTutor.tsx
