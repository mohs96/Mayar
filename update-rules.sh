#!/bin/bash
cat << 'INNER' > firestore.rules
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
    function isSignedIn() { return request.auth != null; }
    function getRole() {
      return exists(/databases/$(database)/documents/userRoles/$(request.auth.uid)) ?
        get(/databases/$(database)/documents/userRoles/$(request.auth.uid)).data.role : null;
    }
    function isAdmin() {
      let r = getRole();
      return isSignedIn() && (r == 'admin' || r == 'super_admin');
    }
    function isEditorOrAdmin() {
      let r = getRole();
      return isSignedIn() && (r == 'editor' || r == 'admin' || r == 'super_admin');
    }
    function isStaff() {
      let r = getRole();
      return isSignedIn() && (r == 'teacher' || r == 'editor' || r == 'admin' || r == 'super_admin');
    }
    function incoming() { return request.resource.data; }
    function existing() { return resource.data; }

    match /studentGroups/{groupId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isAdmin();
    }
    match /studentImportLogs/{logId} {
      allow read, create, update, delete: if isAdmin();
    }
    match /auditLogs/{logId} {
      allow read: if isStaff();
      allow create: if isSignedIn();
      allow update, delete: if false;
    }
    match /userRoles/{userId} {
      allow read: if isSignedIn() && (request.auth.uid == userId || isStaff());
      allow create, update, delete: if isAdmin();
    }
    match /students/{studentId} {
      allow read: if isSignedIn() && (request.auth.uid == studentId || isStaff());
      allow create: if isSignedIn() && request.auth.uid == studentId;
      allow update: if isSignedIn() && (request.auth.uid == studentId || isAdmin()) && (!('email' in incoming().diff(existing()).affectedKeys()));
      allow delete: if isAdmin();
    }
    match /studentCodes/{codeId} {
      allow get: if isSignedIn();
      allow list: if isStaff();
      allow create, update, delete: if isAdmin();
    }
    match /chapters/{chapterId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /units/{unitId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /lessons/{lessonId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /questionBank/{questionId} {
      allow read: if isSignedIn() && (existing().status == 'published' || isStaff());
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /ministerialQuestions/{questionId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /exams/{examId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    match /examQuestions/{examQuestionId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isEditorOrAdmin();
    }
    
    // Integrity for Attempts
    match /attempts/{attemptId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && (
        isStaff() || 
        (existing().studentId == request.auth.uid && !incoming().diff(existing()).affectedKeys().hasAny(['earnedMarks', 'percentage', 'passed', 'correctAnswers', 'wrongAnswers']))
      );
      allow delete: if isAdmin();
    }
    match /studentAnswers/{answerId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && existing().studentId == request.auth.uid;
      allow delete: if isAdmin();
    }
    match /studentProgress/{progressId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && existing().studentId == request.auth.uid;
      allow delete: if isAdmin();
    }
    match /notes/{noteId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && existing().studentId == request.auth.uid;
      allow delete: if isSignedIn() && existing().studentId == request.auth.uid;
    }
    match /bookmarks/{bookmarkId} {
      allow read: if isSignedIn() && existing().studentId == request.auth.uid;
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow delete: if isSignedIn() && existing().studentId == request.auth.uid;
    }
    match /notifications/{notificationId} {
      allow read: if isSignedIn(); 
      allow create, update, delete: if isStaff();
    }
    match /notificationReads/{readId} {
      allow read: if isSignedIn() && existing().userId == request.auth.uid;
      allow create: if isSignedIn() && incoming().userId == request.auth.uid;
      allow update: if isSignedIn() && existing().userId == request.auth.uid;
      allow delete: if isAdmin();
    }
    match /assignments/{assignmentId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isStaff();
    }
    match /assignmentTargets/{targetId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isStaff();
    }
    match /assignmentQuestions/{aqId} {
      allow read: if isSignedIn();
      allow create, update, delete: if isStaff();
    }
    
    // Integrity for Assignment Attempts
    match /assignmentAttempts/{attemptId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && (
        isStaff() || 
        (existing().studentId == request.auth.uid && !incoming().diff(existing()).affectedKeys().hasAny(['earnedMarks', 'percentage', 'passed', 'correctAnswers', 'wrongAnswers']))
      );
      allow delete: if isAdmin();
    }
    
    match /activityLogs/{logId} {
      allow read: if isAdmin();
      allow create: if isSignedIn();
      allow delete: if false;
    }
    match /questionAttempts/{attemptId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if false; 
      allow delete: if isAdmin();
    }
    match /studentStats/{statsId} {
      allow read: if isSignedIn() && (statsId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && statsId == request.auth.uid;
      allow update: if isSignedIn() && (statsId == request.auth.uid || isStaff());
      allow delete: if isAdmin();
    }

    // AI Tutor
    match /aiSettings/system {
      allow read: if isSignedIn(); // students need to know quota, maybe staff needs more
      allow write: if isAdmin();
    }
    
    match /aiConversations/{convId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow delete: if isSignedIn() && existing().studentId == request.auth.uid;
    }

    match /aiMessages/{msgId} {
      allow read: if isSignedIn() && (existing().studentId == request.auth.uid || isStaff());
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update: if isStaff(); // Students can't edit messages
      allow delete: if isAdmin();
    }

    match /aiFeedback/{feedbackId} {
      allow read: if isStaff();
      allow create: if isSignedIn() && incoming().studentId == request.auth.uid;
      allow update, delete: if isAdmin();
    }
  }
}
INNER
