import {type InputHTMLAttributes, type ReactNode, useId, useState} from "react";
import styles from "../../styles/components/auth.module.scss";
import {EyeIcon} from "../account_icons.tsx";

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
    label: string,
    hint?: string,
    error?: string,
    aside?: ReactNode, // at the other end of the label's line
    onChange: (value: string) => void,
};

export default function Field({label, hint, error, aside, type = "text", onChange, ...input}: FieldProps) {
    const id = useId();
    const [shown, setShown] = useState(false);
    const isPassword = type === "password";
    const message = error || hint;

    return (
        <div className={styles.field}>
            <div className={styles.label}>
                <label htmlFor={id}>{label}</label>
                {aside}
            </div>
            <div className={styles.input} data-password={isPassword || undefined}>
                <input {...input} id={id} type={isPassword && shown ? "text" : type} aria-invalid={Boolean(error)}
                       aria-describedby={message ? `${id}-message` : undefined}
                       onChange={event => onChange(event.target.value)}/>
                {isPassword && (
                    <button type="button" title={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>
                        <EyeIcon crossed={shown}/>
                    </button>
                )}
            </div>
            {/* There without a message too, so the button below never moves away while it's being pressed. */}
            <p id={`${id}-message`} className={styles.message} role={error ? "alert" : undefined}
               data-error={Boolean(error)}>{message}</p>
        </div>
    );
}
