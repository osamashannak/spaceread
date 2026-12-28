import {useLocation} from "react-router-dom";
import {useAppSelector} from "../redux/hooks.ts";
import {loginLink} from "./login_redirect.ts";

const ACCOUNT_PAGES = /^\/(account|login|signup|reset-password)\/?$/;

/** The one way into the account from every page: the account itself, or signing in for people who aren't. */
export function useAccountLink() {
    const {pathname, search} = useLocation();
    const status = useAppSelector(state => state.user.status);
    // During a refresh it's the name from before, so nothing jumps.
    const username = useAppSelector(state => state.user.username);
    const isGuest = status === "guest" || !username;
    const isCurrent = ACCOUNT_PAGES.test(pathname);

    return {
        username: isGuest ? "" : username,
        // Until it's known whether they're signed in, the link only keeps its place.
        isKnown: status !== "loading" || Boolean(username),
        isCurrent,
        to: !isGuest ? "/account" : isCurrent ? `/login${search}` : loginLink(pathname + search),
    };
}
