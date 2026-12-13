#!/bin/bash
sed -i '4c\
import { aiTutorRouter } from "./server/routes/aiTutor";\
import { gradingRouter } from "./server/routes/grading";' server.ts

sed -i '11c\
  app.use("/api/ai/tutor", aiTutorRouter);\
  app.use("/api/grading", gradingRouter);\
' server.ts
