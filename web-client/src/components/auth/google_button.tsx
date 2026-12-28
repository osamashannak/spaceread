import {GoogleLogin, GoogleOAuthProvider} from "@react-oauth/google";
import dayjs from "dayjs";
import {useLayoutEffect, useRef, useState} from "react";
import {sendGoogleLogin} from "../../api/auth.ts";
import {getUserFacingError, getUserFacingResponseError} from "../../api/errors.ts";
import {useAppDispatch} from "../../redux/hooks.ts";
import {setUser} from "../../redux/slice/user_slice.ts";
import styles from "../../styles/components/auth.module.scss";
import type {GoogleSignUpProps} from "../../typed/user.ts";

const MAX_WIDTH = 400; // Google doesn't make it wider

/** Google's own button, over the form that does the same without Google. */
export default function GoogleButton({onNewAccount}: { onNewAccount: (account: GoogleSignUpProps) => void }) {
    const dispatch = useAppDispatch();
    const container = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const [error, setError] = useState("");
    const [isBlocked, setIsBlocked] = useState(false);

    // Google draws it at a fixed width, so it has to be told how much room there is.
    useLayoutEffect(() => {
        const measure = () => setWidth(Math.min(container.current?.clientWidth ?? 0, MAX_WIDTH));

        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
    }, []);

    async function signIn(credential: string) {
        setError("");
        const response = await sendGoogleLogin(credential);
        if (!response?.ok) {
            setError(await getUserFacingResponseError(response, "googleLogin"));
            return;
        }

        const account = await response.json();
        if (account.status === "authenticated") {
            dispatch(setUser(account));
        } else {
            onNewAccount({email: account.email, username: account.suggestedUsername, credential});
        }
    }

    // Some networks and extensions don't let Google's code load.
    if (isBlocked) return null;

    return (
        <>
            <div ref={container} className={styles.google}>
                {width > 0 && (
                    <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID} onScriptLoadError={() => setIsBlocked(true)}>
                        <GoogleLogin
                            width={width}
                            type="standard"
                            theme="outline"
                            size="large"
                            text="continue_with"
                            shape="pill"
                            ux_mode="popup"
                            useOneTap={false}
                            locale={dayjs.locale()}
                            use_fedcm_for_prompt
                            itp_support
                            onSuccess={response => {
                                if (response.credential) void signIn(response.credential);
                            }}
                            onError={() => setError(getUserFacingError(undefined, "googleLogin"))}/>
                    </GoogleOAuthProvider>
                )}
            </div>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <p className={styles.or}>or</p>
        </>
    );
}
