const fs = require('fs');
const file = 'firestore.rules';
let code = fs.readFileSync(file, 'utf8');

const newRules = `
    // Student Groups
    match /studentGroups/{groupId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isAdmin();
    }

    // Import Logs
    match /studentImportLogs/{logId} {
      allow read, create, update, delete: if isAdmin();
    }

    // Audit Logs
    match /auditLogs/{logId} {
      allow read, create: if isStaff();
      allow update, delete: if false;
    }
`;

code = code.replace(
  /\/\/ User Roles/,
  newRules + '\n    // User Roles'
);

fs.writeFileSync(file, code);
