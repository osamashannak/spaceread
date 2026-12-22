import styles from "../../styles/components/schedule/credits_done.module.scss";
import AnimatedNumber from "./animated_number.tsx";

/** How far along the degree is. Stays in sight while going through the courses. */
export default function CreditsDone({done, total}: {done: number; total: number}) {
    return (
        <div className={styles.sticky}>
            <section className={styles.bar} aria-label="Credits done">
                <p><strong><AnimatedNumber value={done}/></strong> of {total} credits</p>
                <div className={styles.meter}><span style={{width: `${Math.min(100, done / total * 100)}%`}}/></div>
            </section>
        </div>
    );
}
