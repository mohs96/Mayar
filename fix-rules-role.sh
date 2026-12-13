#!/bin/bash
sed -i 's/allow create, update, delete: if isAdmin();/allow create: if isAdmin() || (isSignedIn() \&\& request.auth.uid == userId \&\& incoming().role == '\''student'\'');\n      allow update, delete: if isAdmin();/g' firestore.rules
