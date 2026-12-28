import {type FormEvent, useState} from "react";
import {sendGoogleSignup} from "../../api/auth.ts";
import {getUserFacingResponseError, readErrorCode} from "../../api/errors.ts";
import {useAppDispatch} from "../../redux/hooks.ts";
import {setUser} from "../../redux/slice/user_slice.ts";
import styles from "../../styles/components/auth.module.scss";
import type {GoogleSignUpProps} from "../../typed/user.ts";
import AuthPanel from "./auth_panel.tsx";
import {checkUsername, USERNAME_HINT} from "./checks.ts";
import Field from "./field.tsx";
import {useFields} from "./use_fields.ts";

/** The last step for someone who is new and came with Google. */
export default function GoogleUsername({account, onBack}: { account: GoogleSignUpProps, onBack: () => void }) {
    const dispatch = useAppDispatch();
    const {values, field, check, setError} = useFields({username: checkUsername}, {username: account.username});
    const [failure, setFailure] = useState("");
    const [sending, setSending] = useState(false);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setFailure("");
        if (!check(event.currentTarget)) return;

        setSending(true);
        const response = await sendGoogleSignup(account.credential, values.username);
        if (response?.ok) {
            dispatch(setUser(await response.json()));
            return;
        }

        const message = await getUserFacingResponseError(response, "googleSignup");
        setSending(false);
        if (await readErrorCode(response) === "username_taken") {
            setError("username", message);
        } else {
            setFailure(message);
        }
    };

    return (
        <AuthPanel title="Choose a username" copy={<>Your new account will use <strong>{account.email}</strong>.</>}>
            <form noValidate onSubmit={submit}>
                <Field label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} hint={USERNAME_HINT} {...field("username")}/>
                {failure && <p className={styles.error} role="alert">{failure}</p>}
                <button type="submit" className={styles.submit} disabled={sending}>{sending ? "Creating..." : "Create account"}</button>
            </form>
            <button type="button" className={styles.back} onClick={onBack}>Use a different account</button>
        </AuthPanel>
    );
}
