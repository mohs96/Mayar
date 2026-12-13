sed -i 's/allow create: if isSignedIn();/allow create: if isStaff();/' firestore.rules
sed -i 's/(existing().studentId == request.auth.uid )/(existing().studentId == request.auth.uid \&\& !incoming().diff(existing()).affectedKeys().hasAny(["earnedMarks", "percentage", "correctAnswers", "wrongAnswers", "passed", "status"]))/g' firestore.rules
