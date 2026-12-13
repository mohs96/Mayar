const fs = require('fs');

let content = fs.readFileSync('server/routes/aiTutor.ts', 'utf8');

// Insert import if not exists
if (!content.includes('import { adminDb } from "../lib/firebaseAdmin";')) {
  content = 'import { adminDb } from "../lib/firebaseAdmin";\n' + content;
}

content = content.replace(/console\.error\("AI Tutor Error \[LOGGED\]:", \{[^]*?type: error\?\.message\?\.includes\("resource_exhausted"\) \? "quota" : "error"\n    \}\);/m,
`    console.error("AI Tutor Error:", error);
    if (adminDb) {
      try {
        await adminDb.collection("aiErrorLogs").add({
          error: error?.message || String(error),
          timestamp: new Date(),
          studentId: req.body?.studentId || "unknown",
          type: error?.message?.includes("resource_exhausted") ? "quota" : "error"
        });
      } catch(e) {
        console.error("Failed to write to aiErrorLogs", e);
      }
    }`);

fs.writeFileSync('server/routes/aiTutor.ts', content);
