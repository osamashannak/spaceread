import {type ReactNode, useEffect, useState} from "react";
import {useNavigate} from "react-router-dom";
import {getLoginRedirect} from "../../lib/login_redirect.ts";
import {useAppSelector} from "../../redux/hooks.ts";
import styles from "../../styles/components/auth.module.scss";
import type {GoogleSignUpProps} from "../../typed/user.ts";
import PageMetadata from "../page_metadata.tsx";
import AuthPanel from "./auth_panel.tsx";
import GoogleButton from "./google_button.tsx";
import GoogleUsername from "./google_username.tsx";

/** What signing in and creating an account share. Once someone is signed in, they go on to where they were headed. */
export default function SignInPage({title, copy, description, other, children}: {
    title: string,
    copy: string,
    description: string,
    other: ReactNode,
    children: ReactNode,
}) {
    const navigate = useNavigate();
    const status = useAppSelector(state => state.user.status);
    // From when the page opened: its address already changes on the way out.
    const [next] = useState(() => new URL(getLoginRedirect(), window.location.origin));
    const [newAccount, setNewAccount] = useState<GoogleSignUpProps>();

    useEffect(() => {
        if (status !== "authenticated") return;

        if (next.origin === window.location.origin) {
            navigate(`${next.pathname}${next.search}${next.hash}`, {replace: true});
        } else {
            window.location.href = next.href;
        }
    }, [navigate, next, status]);

    return (
        <>
            <PageMetadata title={`${title} · SpaceRead`} description={description}/>
            {status !== "guest" ? null : newAccount ? (
                <GoogleUsername account={newAccount} onBack={() => setNewAccount(undefined)}/>
            ) : (
                <AuthPanel title={title} copy={copy} other={other}>
                    <GoogleButton onNewAccount={setNewAccount}/>
                    {children}
                    <p className={styles.terms}>
                        By continuing, you agree to our <a href="/terms-of-service">Terms</a> and <a href="/privacy">Privacy Policy</a>.
                    </p>
                </AuthPanel>
            )}
        </>
    );
}
