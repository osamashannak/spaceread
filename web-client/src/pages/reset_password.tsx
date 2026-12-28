import {type FormEvent, useEffect, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import {resetPassword, sendPasswordResetEmail} from "../api/auth.ts";
import {MailIcon, PersonIcon} from "../components/account_icons.tsx";
import AuthPanel from "../components/auth/auth_panel.tsx";
import {checkEmail, checkPassword, PASSWORD_HINT} from "../components/auth/checks.ts";
import Field from "../components/auth/field.tsx";
import {useFields} from "../components/auth/use_fields.ts";
import PageMetadata from "../components/page_metadata.tsx";
import RowLink from "../components/row_link.tsx";
import {useToast} from "../context/toast.ts";
import {useAppDispatch, useAppSelector} from "../redux/hooks.ts";
import {setUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/components/auth.module.scss";

/** Asks for the email that gets a link, or for the new password when it was opened from that link. */
export default function ResetPassword() {
    const navigate = useNavigate();
    const {hash} = useLocation();
    const tokenInLink = new URLSearchParams(hash.slice(1)).get("token");
    const [token, setToken] = useState(tokenInLink);
    const [linkExpired, setLinkExpired] = useState(false);
    const isLoading = useAppSelector(state => state.user.status === "loading");

    // Takes the link's secret out of the address bar and the history.
    useEffect(() => {
        if (!tokenInLink) return;
        setToken(tokenInLink);
        setLinkExpired(false);
        navigate("/reset-password", {replace: true});
    }, [navigate, tokenInLink]);

    return (
        <>
            <PageMetadata title="Reset your password · SpaceRead" description="Set a new password for your SpaceRead account." noIndex/>
            {token
                ? <NewPassword token={token} onLinkExpired={() => {
                    setToken(null);
                    setLinkExpired(true);
                }}/>
                : !isLoading && <RequestLink linkExpired={linkExpired}/>}
        </>
    );
}

function RequestLink({linkExpired}: { linkExpired: boolean }) {
    const isSignedIn = useAppSelector(state => state.user.status === "authenticated");
    const ownEmail = useAppSelector(state => state.user.email);
    const {values, field, check, setError} = useFields({email: checkEmail}, {email: ownEmail});
    const [sending, setSending] = useState(false);
    const [sentTo, setSentTo] = useState("");

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!check(event.currentTarget)) return;

        setSending(true);
        const email = values.email.trim();
        const result = await sendPasswordResetEmail(email);
        setSending(false);
        if (result.ok) {
            setSentTo(email);
        } else {
            setError("email", result.message);
        }
    };

    const other = isSignedIn
        ? <RowLink icon={<PersonIcon/>} viewTransition to="/account">Back to your account</RowLink>
        : <RowLink icon={<PersonIcon/>} viewTransition to="/login">Back to sign in</RowLink>;

    if (sentTo) {
        return (
            <AuthPanel title="Check your email" icon={<MailIcon/>} other={other} copy={sentTo === ownEmail
                ? <>We sent <strong>{sentTo}</strong> a link to set a new password. It works once, for one hour.</>
                : <>If <strong>{sentTo}</strong> has an account, we sent it a link to set a new password. It works once, for one hour.</>
            }>
                <p className={styles.copy}>Nothing there? Look in your spam folder, or check that this is the email you signed up with.</p>
                <button type="button" className={styles.again} onClick={() => setSentTo("")}>Use a different email</button>
            </AuthPanel>
        );
    }

    return (
        <AuthPanel
            title={linkExpired ? "This link no longer works" : isSignedIn ? "Change your password" : "Reset your password"}
            copy={linkExpired
                ? "It has expired or was already used. Enter your email to get a new one."
                : isSignedIn
                    ? "We'll email you a link to set a new one."
                    : "Enter the email of your account and we'll send you a link to set a new one."}
            other={other}
        >
            <form noValidate onSubmit={submit}>
                <Field label="Email" type="email" autoComplete="email" {...field("email")}/>
                <button type="submit" className={styles.submit} disabled={sending}>{sending ? "Sending..." : "Send link"}</button>
            </form>
        </AuthPanel>
    );
}

function NewPassword({token, onLinkExpired}: { token: string, onLinkExpired: () => void }) {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const toast = useToast();
    const {values, field, check, setError} = useFields({password: checkPassword});
    const [saving, setSaving] = useState(false);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!check(event.currentTarget)) return;

        setSaving(true);
        const result = await resetPassword(token, values.password);
        setSaving(false);
        if (result.ok) {
            dispatch(setUser(result.data));
            toast.success("Your new password is set, and you're signed in.");
            navigate("/account", {replace: true});
        } else if (result.status === 410) {
            onLinkExpired();
        } else {
            setError("password", result.message);
        }
    };

    return (
        <AuthPanel title="Set a new password" copy="You'll be signed out everywhere else.">
            <form noValidate onSubmit={submit}>
                <Field label="New password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} {...field("password")}/>
                <button type="submit" className={styles.submit} disabled={saving}>{saving ? "Saving..." : "Save password"}</button>
            </form>
        </AuthPanel>
    );
}
