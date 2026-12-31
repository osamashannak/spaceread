import {
    BookOpen,
    ChartLine,
    EyeOff,
    FileCheck,
    Files,
    Flag,
    GraduationCap,
    History,
    House,
    ImageIcon,
    type LucideIcon,
    MessageSquareText,
    MessagesSquare,
    Settings,
    UserRoundPlus,
    VenetianMask,
} from "lucide-react";
import type {AdminQueueCounts} from "@/lib/admin_api";

export type NavItem = {
    to: string;
    label: string;
    icon: LucideIcon;
    /** The queue whose size is shown beside it. */
    queue?: keyof AdminQueueCounts;
    /** Other words the search should find it by. */
    keywords?: string;
    /** Also current on the pages under its address. */
    section?: string;
};

export const navigation: { label?: string; items: NavItem[] }[] = [
    {items: [{to: "/", label: "Home", icon: House, keywords: "overview dashboard to do"}]},
    {
        label: "Reviews",
        items: [
            {to: "/reviews/reported", label: "Reported", icon: Flag, queue: "reported_reviews", keywords: "reviews reports moderation"},
            {to: "/reviews/held", label: "Held by the filter", icon: EyeOff, queue: "held_reviews", keywords: "reviews automatic hidden flagged"},
            {to: "/reviews", label: "All reviews", icon: MessageSquareText},
            {to: "/replies", label: "Replies", icon: MessagesSquare, queue: "reported_replies", keywords: "comments reported reports"},
            {to: "/photos", label: "Photos", icon: ImageIcon, keywords: "attachments images"},
            {to: "/fakes/votes", section: "/fakes", label: "Suspected fakes", icon: VenetianMask, keywords: "suspicious ratings votes likes repeated spam duplicate"},
        ],
    },
    {
        label: "Files",
        items: [
            {to: "/files/review", label: "Review files", icon: FileCheck, queue: "course_files", keywords: "fast course files approve"},
            {to: "/files", label: "All files", icon: Files, keywords: "course files scan"},
        ],
    },
    {
        label: "Catalog",
        items: [
            {to: "/requests", label: "Professor requests", icon: UserRoundPlus, queue: "professor_requests", keywords: "add professor"},
            {to: "/professors", label: "Professors", icon: GraduationCap, keywords: "merge edit catalog"},
            {to: "/courses", label: "Courses", icon: BookOpen, keywords: "rename catalog"},
        ],
    },
    {
        label: "Admin",
        items: [
            {to: "/statistics", label: "Statistics", icon: ChartLine, keywords: "insights charts numbers"},
            {to: "/activity", label: "Activity log", icon: History, keywords: "audit history decisions"},
            {to: "/settings", label: "Settings", icon: Settings, keywords: "reasons theme dark mode"},
        ],
    },
];
