import {useState} from "react";
import {logout as sendLogoutRequest} from "../api/auth.ts";
import {useAppDispatch} from "../redux/hooks.ts";
import {setUnreadCount} from "../redux/slice/notification_slice.ts";
import {clearUser} from "../redux/slice/user_slice.ts";

export function useLogout() {
    const dispatch = useAppDispatch();
    const [loggingOut, setLoggingOut] = useState(false);

    async function logout() {
        if (loggingOut) return;

        setLoggingOut(true);
        const response = await sendLogoutRequest();
        setLoggingOut(false);

        if (response?.ok || response?.status === 401) {
            dispatch(clearUser());
            dispatch(setUnreadCount(0));
        }
    }

    return {loggingOut, logout};
}
