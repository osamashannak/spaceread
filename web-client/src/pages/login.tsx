import {type FormEvent, useState} from "react";
import {Link, useLocation} from "react-router-dom";
import {sendLoginRequest} from "../api/auth.ts";
import {getLoginError} from "../api/errors.ts";
import {PersonIcon} from "../components/account_icons.tsx";
import Field from "../components/auth/field.tsx";
import SignInPage from "../components/auth/sign_in_page.tsx";
import {useFields} from "../components/auth/use_fields.ts";
import RowLink from "../components/row_link.tsx";
import {useAppDispatch} from "../redux/hooks.ts";
import {setUser} from "../redux/slice/user_slice.ts";
import styles from "../styles/components/auth.module.scss";

export default function Login() {
    const {search} = useLocation();

    return (
        <SignInPage
            title="Sign in"
            copy="Manage the files you shared, and get your notifications on any device."
            description="Sign in to SpaceRead to manage the files you shared."
            other={<RowLink icon={<PersonIcon/>} viewTransition to={`/signup${search}`}>New to SpaceRead? <strong>Create an account</strong></RowLink>}
        >
            <LoginForm/>
        </SignInPage>
    );
}

function LoginForm() {
    const dispatch = useAppDispatch();
    const {values, field, check, setError} = useFields({
        id: id => id.trim() ? undefined : "Enter your email or username.",
        password: password => password ? undefined : "Enter your password.",
    });
    const [failure, setFailure] = useState("");
    const [sending, setSending] = useState(false);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setFailure("");
        if (!check(event.currentTarget)) return;

        setSending(true);
        const id = values.id.trim();
        const response = await sendLoginRequest(id, values.password);
        if (response?.ok) {
            dispatch(setUser(await response.json()));
            return;
        }

        setSending(false);
        const message = getLoginError(response, id);
        if (response?.status === 401) {
            setError("password", message);
        } else {
            setFailure(message);
        }
    };

    return (
        <form noValidate onSubmit={submit}>
            <Field label="Email or username" autoComplete="username" autoCapitalize="none" spellCheck={false} {...field("id")}/>
            {/* That page has to load on its own to be left out of the reports, see main.tsx. */}
            <Field label="Password" type="password" autoComplete="current-password" {...field("password")}
                   aside={<Link reloadDocument to="/reset-password">Forgot password?</Link>}/>
            {failure && <p className={styles.error} role="alert">{failure}</p>}
            <button type="submit" className={styles.submit} disabled={sending}>{sending ? "Signing in..." : "Sign in"}</button>
        </form>
    );
}
