import {Navigate, createBrowserRouter} from "react-router-dom";
import {AdminLayout} from "@/layouts/admin_layout";
import {ModerationPage} from "@/pages/moderation";
import {ReasonsPage} from "@/pages/reasons";
import {SuspiciousReviewsPage} from "@/pages/suspicious_reviews";
import {SuspiciousReviewRatingsPage} from "@/pages/suspicious_review_ratings";
import {CourseFilesPage} from "@/pages/course_files";
import {CourseFileReviewPage} from "@/pages/course_file_review";
import {ProfessorRequestsPage} from "@/pages/professor_requests";
import {StatisticsPage} from "@/pages/statistics";
import {ProfessorsPage} from "@/pages/professors";
import {CoursesPage} from "@/pages/courses";

export const router = createBrowserRouter([
    {
        path: "/",
        element: <AdminLayout/>,
        children: [
            {index: true, element: <Navigate to="/reviews" replace/>},
            {path: "reviews", element: <ModerationPage/>},
            {path: "reviews/suspicious", element: <SuspiciousReviewsPage/>},
            {path: "review-ratings/suspicious", element: <SuspiciousReviewRatingsPage/>},
            {path: "course-files", element: <CourseFilesPage/>},
            {path: "course-files/review", element: <CourseFileReviewPage/>},
            {path: "professor-requests", element: <ProfessorRequestsPage/>},
            {path: "reasons", element: <ReasonsPage/>},
            {path: "statistics", element: <StatisticsPage/>},
            {path: "professors", element: <ProfessorsPage/>},
            {path: "courses", element: <CoursesPage/>},
            {path: "*", element: <Navigate to="/reviews" replace/>},
        ],
    },
]);
