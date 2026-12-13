#!/bin/bash
awk '
/import { createServer as createViteServer } from .vite.;/ {
    print $0;
    print "import { aiTutorRouter } from \"./server/routes/aiTutor\";";
    next
}
/app.use\(express.json\(\)\);/ {
    print $0;
    print "  app.use(\"/api/ai/tutor\", aiTutorRouter);";
    next
}
{print}
' server.ts > server.ts.tmp
mv server.ts.tmp server.ts
