const numbers = new Intl.NumberFormat("en-US");
const dates = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", year: "numeric"});
const datesThisYear = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short"});
const dateTimes = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true});
const times = new Intl.DateTimeFormat("en-GB", {hour: "numeric", minute: "2-digit", hour12: true});

export function formatNumber(value: number) {
    return numbers.format(value);
}

/** "3 reports", "1 report". */
export function count(value: number, one: string, many = `${one}s`) {
    return `${formatNumber(value)} ${value === 1 ? one : many}`;
}

export function formatDate(value: string) {
    const date = new Date(value);
    return (date.getFullYear() === new Date().getFullYear() ? datesThisYear : dates).format(date);
}

export function formatDateTime(value: string) {
    return dateTimes.format(new Date(value));
}

/** The time to the second in the UAE and in UTC, wherever the admin is. */
export function formatExactTime(value: string) {
    return [["Asia/Dubai", "UAE time"], ["UTC", "UTC"]].map(([timeZone, name]) => {
        const time = new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone});
        return `${time.format(new Date(value))} ${name}`;
    });
}

export function formatTime(value: string) {
    return times.format(new Date(value));
}

/** "Today", "Yesterday" or a date. */
export function formatDay(value: string) {
    const date = new Date(value);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return "Today";
    if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
    return formatDate(value);
}

/** "5 minutes", "3 days", "2 months". */
export function duration(seconds: number) {
    const units: [string, number][] = [["year", 365 * 86400], ["month", 30 * 86400], ["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [unit, size] of units) {
        if (seconds >= size) return count(Math.floor(seconds / size), unit);
    }
    return "less than a minute";
}

/** "3 days ago", or a date once it is more than a month old. */
export function timeAgo(value: string) {
    const seconds = (Date.now() - Date.parse(value)) / 1000;
    if (seconds < 60) return "just now";
    return seconds < 30 * 86400 ? `${duration(seconds)} ago` : formatDate(value);
}

export function age(value: string) {
    return duration((Date.now() - Date.parse(value)) / 1000);
}

export function formatBytes(value: number) {
    if (value < 1024 * 1024) return `${Math.max(Math.round(value / 1024), 1)} KB`;
    return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

/** "Chrome on Windows". Full user agents are too long to compare at a glance. */
export function deviceName(userAgent?: string) {
    if (!userAgent) return "Unknown device";
    const find = (options: [RegExp, string][]) => options.find(([pattern]) => pattern.test(userAgent))?.[1];
    const browser = find([[/Edg/, "Edge"], [/SamsungBrowser/, "Samsung Internet"], [/OPR|Opera/, "Opera"], [/CriOS|Chrome/, "Chrome"], [/FxiOS|Firefox/, "Firefox"], [/Instagram/, "Instagram"], [/Snapchat/, "Snapchat"], [/Safari/, "Safari"]]);
    const system = find([[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS X/, "Mac"], [/Linux/, "Linux"]]);
    if (browser && system) return `${browser} on ${system}`;
    return browser ?? system ?? "Unknown device";
}

export function errorMessage(error: unknown, fallback = "That didn't work. Please try again.") {
    if (!(error instanceof Error) || !error.message || error.message === "Failed to fetch") return fallback;
    return error.message.charAt(0).toUpperCase() + error.message.slice(1);
}
