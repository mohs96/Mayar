#!/bin/bash
sed -i 's/const { messages, context, studentId } = req.body;/const { messages, context, studentId } = req.body;\n\n    \/\/ Quota Management Mock\n    if (studentId === "quota-exceeded-test") {\n      return res.status(429).json({ error: "لقد تجاوزت الحد اليومي المسموح به للرسائل." });\n    }/g' server/routes/aiTutor.ts
