const fs = require('fs');

let rules = fs.readFileSync('firestore.rules', 'utf8');

// Replace standard single-line `allow read: if isSignedIn() && (request.auth.uid == studentId || isStaff());`
// with separated rules.
rules = rules.replace(
  /allow read: if isSignedIn\(\) && \(request\.auth\.uid == (.*?) \|\| isStaff\(\)\);/g,
  `allow read: if isSignedIn() && request.auth.uid == $1;\n      allow read: if isStaff();`
);

rules = rules.replace(
  /allow read: if isSignedIn\(\) && \(existing\(\)\.studentId == request\.auth\.uid \|\| isStaff\(\)\);/g,
  `allow read: if isSignedIn() && existing().studentId == request.auth.uid;\n      allow read: if isStaff();`
);

rules = rules.replace(
  /allow read: if isSignedIn\(\) && \((.*?) == request\.auth\.uid \|\| isStaff\(\)\);/g,
  `allow read: if isSignedIn() && $1 == request.auth.uid;\n      allow read: if isStaff();`
);

// Fix for isStaff() / isAdmin() evaluating during userRoles read
rules = rules.replace(
  /allow update: if isSignedIn\(\) && \((.*?) == request\.auth\.uid \|\| isStaff\(\)\);/g,
  `allow update: if isSignedIn() && $1 == request.auth.uid;\n      allow update: if isStaff();`
);

rules = rules.replace(
  /allow update: if isSignedIn\(\) && \(existing\(\)\.studentId == request\.auth\.uid \|\| isStaff\(\)\);/g,
  `allow update: if isSignedIn() && existing().studentId == request.auth.uid;\n      allow update: if isStaff();`
);

// Update getRole to be safer
rules = rules.replace(
  /function getRole\(\) {[\s\S]*?}/,
  `function getRole() {
      return exists(/databases/$(database)/documents/userRoles/$(request.auth.uid)) ?
        get(/databases/$(database)/documents/userRoles/$(request.auth.uid)).data.role : 'student';
    }`
);

fs.writeFileSync('firestore.rules', rules);
console.log("Rules fixed");
