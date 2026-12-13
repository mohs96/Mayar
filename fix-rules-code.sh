#!/bin/bash
sed -i 's/allow create, update, delete: if isAdmin();/allow create, delete: if isAdmin();\n      allow update: if isAdmin() || (isSignedIn() \&\& existing().status == '\''unused'\'' \&\& incoming().status == '\''used'\'' \&\& incoming().usedBy == request.auth.uid);/g' firestore.rules
