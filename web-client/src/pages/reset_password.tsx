import {type FormEvent, useEffect, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import {resetPassword, sendPasswordResetEmail} from "../api/auth.ts";
import PageMetadata from "../components/page_metadata.tsx";
import {useToast} from "../context/toast.ts";
import {useAppDispatch} from "../redux/hooks.ts";
import {setUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/pages/reset_password.module.scss";
import {isEmailValid, isPasswordValid} from "../utils.ts";

/** Asks for the email that gets a link, or for the new password when it was opened from that link. */
export default function ResetPassword() {
    const navigate = useNavigate();
    const {hash} = useLocation();
    const tokenInLink = new URLSearchParams(hash.slice(1)).get("token");
    const [token, setToken] = useState(tokenInLink);
    const [linkExpired, setLinkExpired] = useState(false);

    // Takes the link's secret out of the address bar and the history.
    useEffect(() => {
        if (!tokenInLink) return;
        setToken(tokenInLink);
        setLinkExpired(false);
        navigate("/reset-password", {replace: true});
    }, [navigate, tokenInLink]);

    return (
        <div className={styles.page}>
            <PageMetadata title="Reset your password · SpaceRead" description="Set a new password for your SpaceRead account." noIndex/>
            {token
                ? <NewPassword token={token} onLinkExpired={() => {
                    setToken(null);
                    setLinkExpired(true);
                }}/>
                : <RequestLink linkExpired={linkExpired}/>}
        </div>
    );
}

function RequestLink({linkExpired}: { linkExpired: boolean }) {
    const [email, setEmail] = useState("");
    const [error, setError] = useState("");
    const [sending, setSending] = useState(false);
    const [sentTo, setSentTo] = useState("");

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const address = email.trim();
        if (!isEmailValid(address)) {
            setError("Enter the email of your account, like name@example.com.");
            return;
        }

        setError("");
        setSending(true);
        const result = await sendPasswordResetEmail(address);
        setSending(false);
        if (result.ok) {
            setSentTo(address);
        } else {
            setError(result.message);
        }
    };

    if (sentTo) {
        return (
            <div role="status">
                <h1>Check your email</h1>
                <p>If <strong>{sentTo}</strong> has an account, we sent it a link to set a new password. The link works for one hour.</p>
                <p>Nothing there? Look in your spam folder, or check that this is the email you signed up with.</p>
                <button type="button" className={styles.textButton} onClick={() => setSentTo("")}>Use a different email</button>
            </div>
        );
    }

    return (
        <form noValidate onSubmit={submit}>
            <h1>{linkExpired ? "This link no longer works" : "Reset your password"}</h1>
            <p>{linkExpired
                ? "It has expired or was already used. Enter your email to get a new one."
                : "Enter the email of your account and we'll send you a link to set a new password."}</p>
            <Field label="Email" type="email" autoComplete="email" value={email} error={error} onChange={value => {
                setEmail(value);
                setError("");
            }}/>
            <button type="submit" className={styles.submit} disabled={sending}>{sending ? "Sending..." : "Send link"}</button>
        </form>
    );
}

function NewPassword({token, onLinkExpired}: { token: string, onLinkExpired: () => void }) {
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const toast = useToast();
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        const valid = isPasswordValid(password);
        if (valid !== true) {
            setError(valid);
            return;
        }

        setError("");
        setSaving(true);
        const result = await resetPassword(token, password);
        setSaving(false);
        if (result.ok) {
            dispatch(setUser(result.data));
            toast.success("Your new password is set, and you're signed in.");
            navigate(result.data.redirect ?? "/professor", {replace: true});
        } else if (result.status === 410) {
            onLinkExpired();
        } else {
            setError(result.message);
        }
    };

    return (
        <form noValidate onSubmit={submit}>
            <h1>Set a new password</h1>
            <p>This signs you out everywhere else.</p>
            <Field label="New password" type="password" autoComplete="new-password" hint="At least 8 characters" value={password}
                   error={error} onChange={value => {
                setPassword(value);
                setError("");
            }}/>
            <button type="submit" className={styles.submit} disabled={saving}>{saving ? "Saving..." : "Save password"}</button>
        </form>
    );
}

function Field({label, type, autoComplete, hint, value, error, onChange}: {
    label: string,
    type: "email" | "password",
    autoComplete: string,
    hint?: string,
    value: string,
    error: string,
    onChange: (value: string) => void
}) {
    const message = error || hint;

    return (
        <div className={styles.field}>
            <label htmlFor="reset-field">{label}</label>
            <input id="reset-field" type={type} autoComplete={autoComplete} value={value} aria-invalid={Boolean(error)}
                   aria-describedby={message ? "reset-message" : undefined} onChange={event => onChange(event.target.value)}/>
            {message && <span id="reset-message" role={error ? "alert" : undefined} data-error={Boolean(error)}>{message}</span>}
        </div>
    );
}
