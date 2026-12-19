import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { StudentLayout } from './layouts/StudentLayout';
import { AuthProvider } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { Home } from './pages/public/Home';
import { StudentDashboard } from './pages/student/StudentDashboard';
import { StudentStudyPlan } from './pages/student/StudentStudyPlan';
import { StudentMistakes } from './pages/student/StudentMistakes';
import { StudentAdaptivePractice } from './pages/student/StudentAdaptivePractice';
import { StudentAchievements } from './pages/student/StudentAchievements';
import { StudentProgress } from './pages/student/StudentProgress';
import { StudentSearch } from './pages/student/StudentSearch';
import { StudentFlashcards } from './pages/student/StudentFlashcards';
import { Curriculum } from './pages/student/Curriculum';
import { ChapterView } from './pages/student/ChapterView';
import { UnitView } from './pages/student/UnitView';
import { LessonView } from './pages/student/LessonView';
import { Login } from './pages/public/Login';
import { Activate } from './pages/public/Activate';
import { PrivacyPolicy } from './pages/public/PrivacyPolicy';
import { AdminLayout } from './layouts/AdminLayout';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminStudentAnalytics } from './pages/admin/AdminStudentAnalytics';
import { AdminAcademicAnalytics } from './pages/admin/AdminAcademicAnalytics';
import { AdminQuestionAnalytics } from './pages/admin/AdminQuestionAnalytics';
import { AdminMinisterialAnalytics } from './pages/admin/AdminMinisterialAnalytics';
import { AdminRankings } from './pages/admin/AdminRankings';
import { AdminActivity } from './pages/admin/AdminActivity';
import { AdminSystemHealth } from './pages/admin/AdminSystemHealth';
import { AdminReports } from './pages/admin/AdminReports';
import { AdminSettings } from './pages/admin/AdminSettings';
import { TeacherGradingCenter } from './pages/admin/TeacherGradingCenter';
import { TeacherDashboard } from './pages/admin/TeacherDashboard';
import { AdminCurriculum } from './pages/admin/AdminCurriculum';
import { AdminCurriculumCompletion } from './pages/admin/AdminCurriculumCompletion';
import { AdminLessonEditor } from './pages/admin/AdminLessonEditor';
import { AdminStudents } from './pages/admin/AdminStudents';
import { AdminStudentCodes } from './pages/admin/AdminStudentCodes';
import { AdminStudentProfile } from './pages/admin/AdminStudentProfile';
import { AdminStudentImport } from './pages/admin/AdminStudentImport';
import { AdminGroups } from './pages/admin/AdminGroups';
import { AdminGroupDetails } from './pages/admin/AdminGroupDetails';
import { AdminGoogleSheets } from './pages/admin/AdminGoogleSheets';
import { AdminQuestions } from './pages/admin/AdminQuestions';
import { AdminQuestionEditor } from './pages/admin/AdminQuestionEditor';
import { AdminExams } from './pages/admin/AdminExams';
import { AdminExamEditor } from './pages/admin/AdminExamEditor';
import { AdminExamAnalytics } from './pages/admin/AdminExamAnalytics';
import { TeacherExamMonitor } from './pages/admin/TeacherExamMonitor';
import { AdminAssignments } from './pages/admin/AdminAssignments';
import { AdminAssignmentBuilder } from './pages/admin/AdminAssignmentBuilder';
import { AdminAssignmentAnalytics } from './pages/admin/AdminAssignmentAnalytics';
import { AdminNotifications } from './pages/admin/AdminNotifications';
import { AdminCalendar } from './pages/admin/AdminCalendar';
import { QuestionsBank } from './pages/student/QuestionsBank';
import { QuestionView } from './pages/student/QuestionView';
import { MinisterialQuestions } from './pages/student/MinisterialQuestions';
import { StudentExams } from './pages/student/StudentExams';
import { ExamPlayer } from './pages/student/ExamPlayer';
import { ExamResult } from './pages/student/ExamResult';
import { StudentNotifications } from './pages/student/StudentNotifications';
import { StudentAssignments } from './pages/student/StudentAssignments';
import { StudentAssignmentDetails } from './pages/student/StudentAssignmentDetails';
import { AssignmentPlayer } from './pages/student/AssignmentPlayer';
import { StudentAssignmentResult } from './pages/student/StudentAssignmentResult';
import { StudentCalendar } from './pages/student/StudentCalendar';
import { StudentAiTutor } from './pages/student/StudentAiTutor';
import { StudentTextbooks } from './pages/student/StudentTextbooks';
import { StudentTextbookReader } from './pages/student/StudentTextbookReader';
import { StudentEducationalFiles } from './pages/student/StudentEducationalFiles';
import { StudentChartsStudio } from './pages/student/StudentChartsStudio';
import { LiveTranslatePage } from './pages/shared/LiveTranslatePage';
import { AdminContentStudio } from './pages/admin/AdminContentStudio';
import { AdminEducationalFiles } from './pages/admin/AdminEducationalFiles';
import { RoleGuard } from "./components/guards/RoleGuard";
import { AdminAiMonitoring } from "./pages/admin/AdminAiMonitoring";
import { StudentProfile } from "./pages/student/StudentProfile";
import { ParentLayout } from "./layouts/ParentLayout";
import { ParentDashboard } from "./pages/parent/ParentDashboard";
import { SupervisorLayout } from "./layouts/SupervisorLayout";
import { SupervisorDashboard } from "./pages/supervisor/SupervisorDashboard";
import { AdminSupervisors } from "./pages/admin/AdminSupervisors";

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
          {/* Public Routes */}
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/activate" element={<Activate />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />

          {/* Student Routes */}
          <Route 
            path="/student" 
            element={
              <RoleGuard allowedRoles={['student']}>
                <StudentLayout />
              </RoleGuard>
            }
          >
            <Route index element={<StudentDashboard />} />
            <Route path="curriculum" element={<Curriculum />} />
            <Route path="chapter/:id" element={<ChapterView />} />
            <Route path="unit/:id" element={<UnitView />} />
            <Route path="lesson/:id" element={<LessonView />} />
            <Route path="questions" element={<QuestionsBank />} />
            <Route path="question/:id" element={<QuestionView />} />
            <Route path="ministerial" element={<MinisterialQuestions />} />
            <Route path="exams" element={<StudentExams />} />
            <Route path="exam/:id" element={<ExamPlayer />} />
            <Route path="result/:id" element={<ExamResult />} />
            <Route path="assignments" element={<StudentAssignments />} />
            <Route path="assignment/:id" element={<StudentAssignmentDetails />} />
            <Route path="assignment/:id/play" element={<AssignmentPlayer />} />
            <Route path="assignment-result/:id" element={<StudentAssignmentResult />} />
            <Route path="notifications" element={<StudentNotifications />} />
            <Route path="calendar" element={<StudentCalendar />} />
            <Route path="ai-tutor" element={<StudentAiTutor />} />
            <Route path="study-plan" element={<StudentStudyPlan />} />
            <Route path="adaptive-practice" element={<StudentAdaptivePractice />} />
            <Route path="mistakes" element={<StudentMistakes />} />
            <Route path="achievements" element={<StudentAchievements />} />
            <Route path="progress" element={<StudentProgress />} />
            <Route path="flashcards" element={<StudentFlashcards />} />
            <Route path="textbooks" element={<StudentTextbooks />} />
            <Route path="textbooks/:id" element={<StudentTextbookReader />} />
            <Route path="files" element={<StudentEducationalFiles />} />
            <Route path="charts-studio" element={<StudentChartsStudio />} />
            <Route path="live-translate" element={<LiveTranslatePage />} />
            <Route path="search" element={<StudentSearch />} />
            <Route path="profile" element={<StudentProfile />} />
          </Route>

          {/* Parent Portal Routes */}
          <Route
            path="/parent"
            element={
              <RoleGuard allowedRoles={['parent', 'admin', 'super_admin']}>
                <ParentLayout />
              </RoleGuard>
            }
          >
            <Route index element={<ParentDashboard />} />
          </Route>

          {/* Educational Supervisor Routes */}
          <Route
            path="/supervisor"
            element={
              <RoleGuard allowedRoles={['supervisor', 'admin', 'super_admin']}>
                <SupervisorLayout />
              </RoleGuard>
            }
          >
            <Route index element={<SupervisorDashboard />} />
          </Route>

          {/* Admin Routes */}
          <Route 
            path="/admin" 
            element={
              <RoleGuard allowedRoles={['admin', 'super_admin', 'editor', 'teacher']}>
                <AdminLayout />
              </RoleGuard>
            }
          >
            <Route index element={<AdminDashboard />} />
            <Route path="grading" element={<TeacherGradingCenter />} />
            <Route path="teacher-dashboard" element={<TeacherDashboard />} />
            <Route path="content-studio" element={<AdminContentStudio />} />
            <Route path="files" element={<AdminEducationalFiles />} />
            <Route path="charts-studio" element={<StudentChartsStudio />} />
            <Route path="live-translate" element={<LiveTranslatePage />} />
            <Route path="analytics/students" element={<AdminStudentAnalytics />} />
            <Route path="analytics/academic" element={<AdminAcademicAnalytics />} />
            <Route path="questions/analytics" element={<AdminQuestionAnalytics />} />
            <Route path="ministerial" element={<AdminMinisterialAnalytics />} />
            <Route path="ministerial/analytics" element={<AdminMinisterialAnalytics />} />
            <Route path="rankings" element={<AdminRankings />} />
            <Route path="activity" element={<AdminActivity />} />
            <Route path="system" element={<AdminSystemHealth />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="students" element={<AdminStudents />} />
            <Route path="students/import" element={<AdminStudentImport />} />
            <Route path="students/codes" element={<AdminStudentCodes />} />
            <Route path="students/:id" element={<AdminStudentProfile />} />
            <Route path="groups" element={<AdminGroups />} />
            <Route path="groups/:id" element={<AdminGroupDetails />} />
            <Route path="integrations/google-sheets" element={<AdminGoogleSheets />} />
            <Route path="ai" element={<AdminAiMonitoring />} />
            <Route path="curriculum" element={<AdminCurriculum />} />
            <Route path="curriculum-completion" element={<AdminCurriculumCompletion />} />
            <Route path="lessons/:action/:id" element={<AdminLessonEditor />} />
            <Route path="lessons/:action/:unitId/:chapterId" element={<AdminLessonEditor />} />
            <Route path="questions" element={<AdminQuestions />} />
            <Route path="questions/new" element={<AdminQuestionEditor />} />
            <Route path="questions/edit/:id" element={<AdminQuestionEditor />} />
            <Route path="exams" element={<AdminExams />} />
            <Route path="exams/new" element={<AdminExamEditor />} />
            <Route path="exams/edit/:id" element={<AdminExamEditor />} />
            <Route path="exams/:id/monitor" element={<TeacherExamMonitor />} />
            <Route path="exams/analytics" element={<AdminExamAnalytics />} />
            <Route path="assignments" element={<AdminAssignments />} />
            <Route path="assignments/new" element={<AdminAssignmentBuilder />} />
            <Route path="assignments/edit/:id" element={<AdminAssignmentBuilder />} />
            <Route path="assignments/analytics" element={<AdminAssignmentAnalytics />} />
            <Route path="notifications" element={<AdminNotifications />} />
            <Route path="calendar" element={<AdminCalendar />} />
            <Route path="supervisors" element={<AdminSupervisors />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
          
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

