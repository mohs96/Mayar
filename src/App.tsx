import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
const StudentLayout = lazy(() => import('./layouts/StudentLayout').then((m) => ({ default: m.StudentLayout })));
const AdminLayout = lazy(() => import('./layouts/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const ParentLayout = lazy(() => import('./layouts/ParentLayout').then((m) => ({ default: m.ParentLayout })));
const SupervisorLayout = lazy(() => import('./layouts/SupervisorLayout').then((m) => ({ default: m.SupervisorLayout })));
import { AuthProvider } from './contexts/AuthContext';
import { FocusModeProvider } from './context/FocusModeContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { RoleGuard } from './components/guards/RoleGuard';

// Lazy-loaded Public pages
const Home = lazy(() => import('./pages/public/Home').then((m) => ({ default: m.Home })));
const Login = lazy(() => import('./pages/public/Login').then((m) => ({ default: m.Login })));
const ParentLogin = lazy(() => import('./pages/public/ParentLogin').then((m) => ({ default: m.ParentLogin })));
const StaffLogin = lazy(() => import('./pages/public/StaffLogin').then((m) => ({ default: m.StaffLogin })));
const Activate = lazy(() => import('./pages/public/Activate').then((m) => ({ default: m.Activate })));
const PrivacyPolicy = lazy(() => import('./pages/public/PrivacyPolicy').then((m) => ({ default: m.PrivacyPolicy })));

// Lazy-loaded Student pages
const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard').then((m) => ({ default: m.StudentDashboard })));
const StudentStudyPlan = lazy(() => import('./pages/student/StudentStudyPlan').then((m) => ({ default: m.StudentStudyPlan })));
const StudyOsDashboard = lazy(() => import('./pages/student/StudyOsDashboard').then((m) => ({ default: m.StudyOsDashboard })));
const StudentMistakes = lazy(() => import('./pages/student/StudentMistakes').then((m) => ({ default: m.StudentMistakes })));
const DecisionCheckPage = lazy(() => import('./pages/student/DecisionCheckPage').then((m) => ({ default: m.DecisionCheckPage })));
const StudentAdaptivePractice = lazy(() => import('./pages/student/StudentAdaptivePractice').then((m) => ({ default: m.StudentAdaptivePractice })));
const StudentAchievements = lazy(() => import('./pages/student/StudentAchievements').then((m) => ({ default: m.StudentAchievements })));
const StudentProgress = lazy(() => import('./pages/student/StudentProgress').then((m) => ({ default: m.StudentProgress })));
const StudentSearch = lazy(() => import('./pages/student/StudentSearch').then((m) => ({ default: m.StudentSearch })));
const StudentFlashcards = lazy(() => import('./pages/student/StudentFlashcards').then((m) => ({ default: m.StudentFlashcards })));
const Curriculum = lazy(() => import('./pages/student/Curriculum').then((m) => ({ default: m.Curriculum })));
const ChapterView = lazy(() => import('./pages/student/ChapterView').then((m) => ({ default: m.ChapterView })));
const UnitView = lazy(() => import('./pages/student/UnitView').then((m) => ({ default: m.UnitView })));
const LessonView = lazy(() => import('./pages/student/LessonView').then((m) => ({ default: m.LessonView })));
const QuestionsBank = lazy(() => import('./pages/student/QuestionsBank').then((m) => ({ default: m.QuestionsBank })));
const QuestionView = lazy(() => import('./pages/student/QuestionView').then((m) => ({ default: m.QuestionView })));
const MinisterialQuestions = lazy(() => import('./pages/student/MinisterialQuestions').then((m) => ({ default: m.MinisterialQuestions })));
const MinisterialExamPage = lazy(() => import('./pages/student/MinisterialExamPage').then((m) => ({ default: m.MinisterialExamPage })));
const StudentExams = lazy(() => import('./pages/student/StudentExams').then((m) => ({ default: m.StudentExams })));
const ExamPlayer = lazy(() => import('./pages/student/ExamPlayer').then((m) => ({ default: m.ExamPlayer })));
const ExamResult = lazy(() => import('./pages/student/ExamResult').then((m) => ({ default: m.ExamResult })));
const StudentNotifications = lazy(() => import('./pages/student/StudentNotifications').then((m) => ({ default: m.StudentNotifications })));
const StudentAssignments = lazy(() => import('./pages/student/StudentAssignments').then((m) => ({ default: m.StudentAssignments })));
const StudentAssignmentDetails = lazy(() => import('./pages/student/StudentAssignmentDetails').then((m) => ({ default: m.StudentAssignmentDetails })));
const AssignmentPlayer = lazy(() => import('./pages/student/AssignmentPlayer').then((m) => ({ default: m.AssignmentPlayer })));
const StudentAssignmentResult = lazy(() => import('./pages/student/StudentAssignmentResult').then((m) => ({ default: m.StudentAssignmentResult })));
const StudentCalendar = lazy(() => import('./pages/student/StudentCalendar').then((m) => ({ default: m.StudentCalendar })));
const StudentAiTutor = lazy(() => import('./pages/student/StudentAiTutor').then((m) => ({ default: m.StudentAiTutor })));
const StudentTextbooks = lazy(() => import('./pages/student/StudentTextbooks').then((m) => ({ default: m.StudentTextbooks })));
const StudentTextbookReader = lazy(() => import('./pages/student/StudentTextbookReader').then((m) => ({ default: m.StudentTextbookReader })));
const StudentEducationalFiles = lazy(() => import('./pages/student/StudentEducationalFiles').then((m) => ({ default: m.StudentEducationalFiles })));
const StudentChartsStudio = lazy(() => import('./pages/student/StudentChartsStudio').then((m) => ({ default: m.StudentChartsStudio })));
const StudentProfile = lazy(() => import('./pages/student/StudentProfile').then((m) => ({ default: m.StudentProfile })));
const StudentSubscriptionPage = lazy(() => import('./pages/student/StudentSubscriptionPage').then((m) => ({ default: m.StudentSubscriptionPage })));
const InstantPaperGraderPage = lazy(() => import('./pages/student/InstantPaperGraderPage').then((m) => ({ default: m.InstantPaperGraderPage })));

// Lazy-loaded Universal Textbook Solutions Portal (Phase 2)
const CurriculumLibraryPage = lazy(() => import('./pages/curriculum/CurriculumLibraryPage').then((m) => ({ default: m.CurriculumLibraryPage })));
const TextbookHubPage = lazy(() => import('./pages/curriculum/TextbookHubPage').then((m) => ({ default: m.TextbookHubPage })));
const ExerciseSolutionPage = lazy(() => import('./pages/curriculum/ExerciseSolutionPage').then((m) => ({ default: m.ExerciseSolutionPage })));
const MiyarStudioPage = lazy(() => import('./pages/studio/MiyarStudioPage').then((m) => ({ default: m.MiyarStudioPage })));

// Lazy-loaded Parent & Supervisor pages
const ParentDashboard = lazy(() => import('./pages/parent/ParentDashboard').then((m) => ({ default: m.ParentDashboard })));
const SupervisorDashboard = lazy(() => import('./pages/supervisor/SupervisorDashboard').then((m) => ({ default: m.SupervisorDashboard })));

// Lazy-loaded Admin pages
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminStudentAnalytics = lazy(() => import('./pages/admin/AdminStudentAnalytics').then((m) => ({ default: m.AdminStudentAnalytics })));
const AdminAcademicAnalytics = lazy(() => import('./pages/admin/AdminAcademicAnalytics').then((m) => ({ default: m.AdminAcademicAnalytics })));
const AdminQuestionAnalytics = lazy(() => import('./pages/admin/AdminQuestionAnalytics').then((m) => ({ default: m.AdminQuestionAnalytics })));
const AdminMinisterialAnalytics = lazy(() => import('./pages/admin/AdminMinisterialAnalytics').then((m) => ({ default: m.AdminMinisterialAnalytics })));
const AdminRankings = lazy(() => import('./pages/admin/AdminRankings').then((m) => ({ default: m.AdminRankings })));
const AdminActivity = lazy(() => import('./pages/admin/AdminActivity').then((m) => ({ default: m.AdminActivity })));
const AdminSystemHealth = lazy(() => import('./pages/admin/AdminSystemHealth').then((m) => ({ default: m.AdminSystemHealth })));
const AdminReports = lazy(() => import('./pages/admin/AdminReports').then((m) => ({ default: m.AdminReports })));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings').then((m) => ({ default: m.AdminSettings })));
const TeacherGradingCenter = lazy(() => import('./pages/admin/TeacherGradingCenter').then((m) => ({ default: m.TeacherGradingCenter })));
const TeacherDashboard = lazy(() => import('./pages/admin/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard })));
const AdminCurriculum = lazy(() => import('./pages/admin/AdminCurriculum').then((m) => ({ default: m.AdminCurriculum })));
const AdminCurriculumCompletion = lazy(() => import('./pages/admin/AdminCurriculumCompletion').then((m) => ({ default: m.AdminCurriculumCompletion })));
const AdminLessonEditor = lazy(() => import('./pages/admin/AdminLessonEditor').then((m) => ({ default: m.AdminLessonEditor })));
const AdminStudents = lazy(() => import('./pages/admin/AdminStudents').then((m) => ({ default: m.AdminStudents })));
const AdminStudentCodes = lazy(() => import('./pages/admin/AdminStudentCodes').then((m) => ({ default: m.AdminStudentCodes })));
const AdminStudentProfile = lazy(() => import('./pages/admin/AdminStudentProfile').then((m) => ({ default: m.AdminStudentProfile })));
const AdminStudentImport = lazy(() => import('./pages/admin/AdminStudentImport').then((m) => ({ default: m.AdminStudentImport })));
const AdminGroups = lazy(() => import('./pages/admin/AdminGroups').then((m) => ({ default: m.AdminGroups })));
const AdminGroupDetails = lazy(() => import('./pages/admin/AdminGroupDetails').then((m) => ({ default: m.AdminGroupDetails })));
const AdminGoogleSheets = lazy(() => import('./pages/admin/AdminGoogleSheets').then((m) => ({ default: m.AdminGoogleSheets })));
const AdminQuestions = lazy(() => import('./pages/admin/AdminQuestions').then((m) => ({ default: m.AdminQuestions })));
const AdminQuestionEditor = lazy(() => import('./pages/admin/AdminQuestionEditor').then((m) => ({ default: m.AdminQuestionEditor })));
const AdminExams = lazy(() => import('./pages/admin/AdminExams').then((m) => ({ default: m.AdminExams })));
const AdminExamEditor = lazy(() => import('./pages/admin/AdminExamEditor').then((m) => ({ default: m.AdminExamEditor })));
const AdminExamAnalytics = lazy(() => import('./pages/admin/AdminExamAnalytics').then((m) => ({ default: m.AdminExamAnalytics })));
const TeacherExamMonitor = lazy(() => import('./pages/admin/TeacherExamMonitor').then((m) => ({ default: m.TeacherExamMonitor })));
const AdminAssignments = lazy(() => import('./pages/admin/AdminAssignments').then((m) => ({ default: m.AdminAssignments })));
const AdminAssignmentBuilder = lazy(() => import('./pages/admin/AdminAssignmentBuilder').then((m) => ({ default: m.AdminAssignmentBuilder })));
const AdminAssignmentAnalytics = lazy(() => import('./pages/admin/AdminAssignmentAnalytics').then((m) => ({ default: m.AdminAssignmentAnalytics })));
const AdminNotifications = lazy(() => import('./pages/admin/AdminNotifications').then((m) => ({ default: m.AdminNotifications })));
const AdminCalendar = lazy(() => import('./pages/admin/AdminCalendar').then((m) => ({ default: m.AdminCalendar })));
const AdminContentStudio = lazy(() => import('./pages/admin/AdminContentStudio').then((m) => ({ default: m.AdminContentStudio })));
const AdminEducationalFiles = lazy(() => import('./pages/admin/AdminEducationalFiles').then((m) => ({ default: m.AdminEducationalFiles })));
const AdminAiMonitoring = lazy(() => import('./pages/admin/AdminAiMonitoring').then((m) => ({ default: m.AdminAiMonitoring })));
const AdminCortex = lazy(() => import('./pages/admin/AdminCortex').then((m) => ({ default: m.AdminCortex })));
const AdminCurriculumStudio = lazy(() => import('./pages/admin/AdminCurriculumStudio').then((m) => ({ default: m.AdminCurriculumStudio })));
const AdminSupervisors = lazy(() => import('./pages/admin/AdminSupervisors').then((m) => ({ default: m.AdminSupervisors })));
const AdminSubscriptionsPage = lazy(() => import('./pages/admin/AdminSubscriptionsPage').then((m) => ({ default: m.AdminSubscriptionsPage })));

function RouteLoadingFallback() {
  return (
    <div
      dir="rtl"
      className="flex min-h-[50vh] w-full flex-col items-center justify-center gap-3 text-slate-500 font-cairo"
    >
      <Loader2 className="h-7 w-7 animate-spin text-primary-600" />
      <span className="text-sm font-medium">جاري تحميل الصفحة...</span>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <FocusModeProvider>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<Login />} />
              <Route path="/login/parent" element={<ParentLogin />} />
              <Route path="/login/staff" element={<StaffLogin />} />
              <Route path="/activate" element={<Activate />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />

              {/* Universal Textbook Solutions Hub & Verified Step-by-Step Solutions */}
              <Route path="/library" element={<CurriculumLibraryPage />} />
              <Route path="/curriculum" element={<CurriculumLibraryPage />} />
              <Route path="/curriculum/textbooks/:textbookId" element={<TextbookHubPage />} />
              <Route path="/curriculum/exercises/:exerciseId" element={<ExerciseSolutionPage />} />
              <Route path="/studio/:textbookId" element={<MiyarStudioPage />} />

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
                <Route path="ministerial-exam" element={<MinisterialExamPage />} />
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
                <Route path="study-plan" element={<StudyOsDashboard />} />
                <Route path="study-os" element={<StudyOsDashboard />} />
                <Route path="legacy-study-plan" element={<StudentStudyPlan />} />
                <Route path="adaptive-practice" element={<StudentAdaptivePractice />} />
                <Route path="mistakes" element={<StudentMistakes />} />
                <Route path="decision-check" element={<DecisionCheckPage />} />
                <Route path="achievements" element={<StudentAchievements />} />
                <Route path="progress" element={<StudentProgress />} />
                <Route path="flashcards" element={<StudentFlashcards />} />
                <Route path="textbooks" element={<StudentTextbooks />} />
                <Route path="textbooks/:id" element={<StudentTextbookReader />} />
                <Route path="files" element={<StudentEducationalFiles />} />
                <Route path="charts-studio" element={<StudentChartsStudio />} />
                <Route path="paper-grader" element={<InstantPaperGraderPage />} />
                <Route path="search" element={<StudentSearch />} />
                <Route path="profile" element={<StudentProfile />} />
                <Route path="subscription" element={<StudentSubscriptionPage />} />
              </Route>

              {/* Convenience alias for Ministerial Exam Simulator */}
              <Route path="/ministerial-exam" element={<Navigate to="/student/ministerial-exam" replace />} />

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
                <Route path="educational-files" element={<AdminEducationalFiles />} />
                <Route path="charts-studio" element={<StudentChartsStudio />} />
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
                <Route
                  path="cortex"
                  element={
                    <RoleGuard allowedRoles={['admin', 'super_admin', 'teacher']}>
                      <AdminCortex />
                    </RoleGuard>
                  }
                />
                <Route path="curriculum" element={<AdminCurriculum />} />
                <Route
                  path="curriculum-studio"
                  element={
                    <RoleGuard allowedRoles={['admin', 'super_admin', 'teacher']}>
                      <AdminCurriculumStudio />
                    </RoleGuard>
                  }
                />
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
                <Route
                  path="subscriptions"
                  element={
                    <RoleGuard allowedRoles={['admin', 'super_admin']}>
                      <AdminSubscriptionsPage />
                    </RoleGuard>
                  }
                />
                <Route path="settings" element={<AdminSettings />} />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          </FocusModeProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
