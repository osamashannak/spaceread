import {createBrowserRouter, Navigate} from "react-router-dom";
import Professor from "../pages/professor.tsx";
import ProfessorLookup from "../pages/professor_lookup.tsx";
import Course from "../pages/course.tsx";
import CourseLookup from "../pages/course_lookup.tsx";
import TermsOfService from "../pages/legal/tos.tsx";
import Privacy from "../pages/legal/privacy.tsx";
import Guidelines from "../pages/legal/guidelines.tsx";
import Login from "../pages/login.tsx";
import SignUp from "../pages/signup.tsx";
import Layout from "../layouts/layout.tsx";
import Notifications from "../pages/notifications.tsx";
import Account from "../pages/account.tsx";
import ResetPassword from "../pages/reset_password.tsx";
import PageNotFound from "../pages/page_not_found.tsx";
import {ErrorPage} from "../pages/error_page.tsx";
import PlannerPage, {PlannerOpening} from "../components/planner_page.tsx";
import {openPlanner} from "../lib/planner_page.ts";
import {PLANNER_OPEN} from "../lib/features.ts";

const Router = createBrowserRouter([
    {
        element: <Layout/>,
        children: [
            {
                path: "/",
                element: <Navigate to={"/professor"} replace/>
            },
            {
                path: "notifications",
                element: <Notifications/>
            },
            {
                path: "account",
                element: <Account/>
            },
            {
                path: "terms-of-service",
                element: <TermsOfService/>
            },
            {
                path: "privacy",
                element: <Privacy/>
            },
            {
                path: "guidelines",
                element: <Guidelines/>
            },
            {
                path: "professor",
                element: <ProfessorLookup/>
            },
            {
                path: "professor/:email",
                errorElement: <ErrorPage/>,
                element: <Professor/>,
            },
            {
                path: "course",
                element: <CourseLookup/>
            },
            {
                path: "course/:tag",
                errorElement: <ErrorPage/>,
                element: <Course/>,
            },
            ...(PLANNER_OPEN ? [{
                path: "schedule",
                errorElement: <ErrorPage/>,
                element: <PlannerPage/>,
                loader: openPlanner,
                // Its own steps have the same address.
                shouldRevalidate: () => false,
                hydrateFallbackElement: <PlannerOpening/>
            }] : []),
            {
                path: "login",
                element: <Login/>
            },
            {
                path: "signup",
                element: <SignUp/>
            },
            {
                path: "reset-password",
                element: <ResetPassword/>
            },
            {
                path: "*",
                element: <PageNotFound/>
            }
        ]
    }
]);

export default Router;
