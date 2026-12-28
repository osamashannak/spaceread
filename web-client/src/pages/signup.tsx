import {type FormEvent, useState} from "react";
import {useLocation} from "react-router-dom";
import {sendSignUpRequest} from "../api/auth.ts";
import {getUserFacingResponseError, readErrorCode} from "../api/errors.ts";
import {PersonIcon} from "../components/account_icons.tsx";
import {checkEmail, checkPassword, checkUsername, PASSWORD_HINT, USERNAME_HINT} from "../components/auth/checks.ts";
import Field from "../components/auth/field.tsx";
import SignInPage from "../components/auth/sign_in_page.tsx";
import {useFields} from "../components/auth/use_fields.ts";
import RowLink from "../components/row_link.tsx";
import {useAppDispatch} from "../redux/hooks.ts";
import {setUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/components/auth.module.scss";

export default function SignUp() {
    const {search} = useLocation();

    return (
        <SignInPage
            title="Create your account"
            copy="Manage your files from any device. What you already posted from this browser comes along."
            description="Create a SpaceRead account to manage the files you share."
            other={<RowLink icon={<PersonIcon/>} viewTransition to={`/login${search}`}>Already have an account? <strong>Sign in</strong></RowLink>}
        >
            <SignUpForm/>
        </SignInPage>
    );
}

function SignUpForm() {
    const dispatch = useAppDispatch();
    const {values, field, check, setError} = useFields({email: checkEmail, username: checkUsername, password: checkPassword});
    const [failure, setFailure] = useState("");
    const [sending, setSending] = useState(false);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setFailure("");
        if (!check(event.currentTarget)) return;

        setSending(true);
        const response = await sendSignUpRequest(values.username, values.email.trim(), values.password);
        if (response?.ok) {
            dispatch(setUser(await response.json()));
            return;
        }

        const code = await readErrorCode(response);
        const message = await getUserFacingResponseError(response, "signup");
        setSending(false);
        if (code === "email_taken") {
            setError("email", message);
        } else if (code === "username_taken") {
            setError("username", message);
        } else {
            setFailure(message);
        }
    };

    return (
        <form noValidate onSubmit={submit}>
            <Field label="Email" type="email" autoComplete="email" {...field("email")}/>
            <Field label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} hint={USERNAME_HINT} {...field("username")}/>
            <Field label="Password" type="password" autoComplete="new-password" hint={PASSWORD_HINT} {...field("password")}/>
            {failure && <p className={styles.error} role="alert">{failure}</p>}
            <button type="submit" className={styles.submit} disabled={sending}>{sending ? "Creating..." : "Create account"}</button>
        </form>
    );
}
