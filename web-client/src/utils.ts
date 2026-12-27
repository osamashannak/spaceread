import icons from "./icons";
import tlds from "tlds";
import {JSX} from "react";

export const URL_REGEX = new RegExp(
    "^" +
    // Protocol part (optional)
    "(?:(?:https?://)?)" +
    // Subdomain part (optional)
    "(?:[a-zA-Z0-9-]+\\.)*" +
    // Domain name part
    "(?:[a-zA-Z0-9-]+" +
    // Top-level domain part
    "(?:\\." + tlds.join("|\\.") + ")" +
    ")" +
    // Port part (optional)
    "(?::\\d+)?" +
    // Path part (optional)
    "(?:/[a-zA-Z0-9-._~:/?#[\\]@!$&'()*+,;=%]*)?" +
    "$"
);

export const formatBytes = (bytes: number, decimals: number = 1) => {
    if (!+bytes) return '0 B'

    const k = 1024
    const dm = decimals < 0 ? 0 : decimals
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB']

    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

const iconClasses = {
    // Media
    "image": icons.image,
    "audio": icons.audio,
    "video": icons.video,
    // Documents
    "application/pdf": icons.pdf,
    "application/msword": icons.word,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": icons.word,
    "application/vnd.ms-powerpoint": icons.powerpoint,
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": icons.powerpoint,
    "application/vnd.ms-excel": icons.excel,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": icons.excel,
    // Archives
    "application/gzip": icons.archive,
    "application/zip": icons.archive,
    "application/x-7z-compressed": icons.archive,
    "application/vnd.rar": icons.archive
};

export function getIconFromMIME(mimeType: string): JSX.Element {

    const candidate = Object.entries(iconClasses).find(([key]) => {
        return mimeType.startsWith(key);
    });

    if (candidate === undefined) {
        return icons.file;
    } else {
        return candidate[1];
    }
}

export const isGifUrl = (url: string) => {
    try {
        return new URL(url, window.location.href).pathname.toLowerCase().endsWith(".gif");
    } catch {
        return false;
    }
}

export const formatRelativeTime = (inputDate: Date) => {

    const now = new Date();
    const diff = Math.abs(now.getTime() - inputDate.getTime());
    const diffDays = Math.floor(diff / (1000 * 3600 * 24));

    if (diffDays > 7) {
        // format in d/mm/yy without time. the year must be 2 digits
        const day = inputDate.getDate();
        const month = inputDate.getMonth() + 1;
        const year = inputDate.getFullYear().toString().slice(-2);
        return day + "/" + month + "/" + year;
    }

    if (diffDays >= 1 && diffDays <= 7) {
        return diffDays + "d";
    }

    const diffHours = Math.floor(diff / (1000 * 3600));
    if (diffHours >= 1 && diffHours <= 24) {
        return diffHours + "h";
    }

    const diffMinutes = Math.floor(diff / (1000 * 60));
    if (diffMinutes >= 1 && diffMinutes <= 60) {
        return diffMinutes + "m";
    }

    const diffSeconds = Math.floor(diff / (1000));

    if (diffSeconds < 10) {
        return "now";
    }

    return diffSeconds + "s";
}

export const convertArabicNumeral = (s: string) => s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const pluralize = (count: number, noun: string) => `${noun}${count !== 1 ? "s" : ''}`;

export const decodeHtmlEntities = (value: string) => {
    const parser = new DOMParser();
    return parser.parseFromString(value, "text/html").documentElement.textContent ?? value;
}


export const isPasswordValid = (password: string) => {

    if (password.length < 8 || password.length > 256) {
        return "Password must be between 8 and 256 characters long."
    }

    return true;
}

export const isEmailValid = (email: string) => {
    const emailRegex = /^[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+$/;
    return emailRegex.test(email);
}

export const isUsernameValid = (username: string) => {
    if (username.match(/[\u0080-\uFFFF]/)) {
        return "Username cannot contain unicode characters."
    }

    if (username.match(/\s/)) {
        return "Username cannot contain spaces."
    }

    if (!username.match(/^[A-Za-z0-9_-]+$/)) {
        return "Username can only contain letters, numbers, underscores, and hyphens."
    }

    if (username.length < 3 || username.length > 20) {
        return "Username must be between 3 and 20 characters long."
    }

    return true;
}
