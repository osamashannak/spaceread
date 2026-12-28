import type {ReactNode} from "react";
import styles from "../../styles/components/auth.module.scss";

/** Every step of getting into an account looks like this: one panel, and where else to go under it. */
export default function AuthPanel({title, copy, icon, other, children}: {
    title: string,
    copy?: ReactNode,
    icon?: ReactNode,
    other?: ReactNode,
    children: ReactNode,
}) {
    return (
        <div className={styles.page}>
            <section className={styles.panel}>
                <div className={styles.content}>
                    {icon && <span className={styles.icon}>{icon}</span>}
                    <h1>{title}</h1>
                    {copy && <p className={styles.copy}>{copy}</p>}
                    {children}
                </div>
            </section>
            {other && <div className={styles.other}>{other}</div>}
        </div>
    );
}
