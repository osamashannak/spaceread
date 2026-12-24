import {Navigate, createBrowserRouter} from "react-router-dom";
import {AdminLayout} from "@/layouts/admin_layout";
import {ActivityPage} from "@/pages/activity";
import {CourseFileReviewPage} from "@/pages/course_file_review";
import {CoursesPage} from "@/pages/courses";
import {FakeReviewsPage} from "@/pages/fake_reviews";
import {FakeVotesPage} from "@/pages/fake_votes";
import {FilesPage} from "@/pages/files";
import {HomePage} from "@/pages/home";
import {PhotosPage} from "@/pages/photos";
import {ProfessorsPage} from "@/pages/professors";
import {RepliesPage} from "@/pages/replies";
import {RequestsPage} from "@/pages/requests";
import {ReviewQueuePage} from "@/pages/review_queue";
import {ReviewsPage} from "@/pages/reviews";
import {SettingsPage} from "@/pages/settings";
import {StatisticsPage} from "@/pages/statistics";

const redirects: Record<string, string> = {
    // Addresses from before the redesign.
    "course-files": "/files",
    "course-files/review": "/files/review",
    "professor-requests": "/requests",
    "reviews/suspicious": "/fakes/reviews",
    "review-ratings/suspicious": "/fakes/votes",
    reasons: "/settings",
    fakes: "/fakes/votes",
};

export const router = createBrowserRouter([
    {
        path: "/",
        element: <AdminLayout/>,
        children: [
            {index: true, element: <HomePage/>},
            {path: "reviews/reported", element: <ReviewQueuePage key="reported" kind="reported"/>},
            {path: "reviews/held", element: <ReviewQueuePage key="held" kind="held"/>},
            {path: "reviews", element: <ReviewsPage/>},
            {path: "replies", element: <RepliesPage/>},
            {path: "photos", element: <PhotosPage/>},
            {path: "fakes/votes", element: <FakeVotesPage/>},
            {path: "fakes/reviews", element: <FakeReviewsPage/>},
            {path: "files/review", element: <CourseFileReviewPage/>},
            {path: "files", element: <FilesPage/>},
            {path: "requests", element: <RequestsPage/>},
            {path: "professors", element: <ProfessorsPage/>},
            {path: "courses", element: <CoursesPage/>},
            {path: "statistics", element: <StatisticsPage/>},
            {path: "activity", element: <ActivityPage/>},
            {path: "settings", element: <SettingsPage/>},
            ...Object.entries(redirects).map(([path, to]) => ({path, element: <Navigate replace to={to}/>})),
            {path: "*", element: <Navigate replace to="/"/>},
        ],
    },
]);
