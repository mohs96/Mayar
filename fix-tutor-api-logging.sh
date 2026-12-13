#!/bin/bash
sed -i '117,126c\
    console.error("AI Tutor Error [LOGGED]:", {\n      error: error?.message || String(error),\n      timestamp: new Date().toISOString(),\n      studentId: req.body?.studentId || "unknown",\n      type: error?.message?.includes("resource_exhausted") ? "quota" : "error"\n    });\n' server/routes/aiTutor.ts

sed -i '127,135d' server/routes/aiTutor.ts
