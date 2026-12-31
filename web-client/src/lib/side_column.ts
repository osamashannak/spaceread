import {isMemorial} from "./memorial_professors.ts";

/**
 * Whether there is something to suggest beside a page: professors and files that go with it. Nothing is
 * suggested beside a memorial, or on pages people come to for one thing, like their account.
 */
export function hasSuggestions(pathname: string) {
    const [, section, id = ""] = pathname.split("/");
    return section === "course" || (section === "professor" && !isMemorial(decodeURIComponent(id)));
}
