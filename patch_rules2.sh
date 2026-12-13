sed -i 's/allow read: if isSignedIn() && (existing().status == '"'"'published'"'"' || isStaff());/allow read: if isStaff();/' firestore.rules
