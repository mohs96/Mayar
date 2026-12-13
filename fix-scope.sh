#!/bin/bash
sed -i 's/studentId: studentId,/studentId: req.body?.studentId || "unknown",/g' server/routes/aiTutor.ts
