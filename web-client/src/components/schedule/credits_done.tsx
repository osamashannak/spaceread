import styles from "../../styles/components/schedule/credits_done.module.scss";
import AnimatedNumber from "./animated_number.tsx";

/** How far along the degree is. Stays in sight while going through the courses. */
export default function CreditsDone({done, total}: {done: number; total: number}) {
    const left = Math.max(0, total - done);
    return (
        <div className={styles.sticky}>
            <section className={styles.bar} aria-label="Credits done">
                <p><strong><AnimatedNumber value={done}/></strong> of {total} credits</p>
                <p className={styles.left}>{left ? <><strong><AnimatedNumber value={left}/></strong> left</> : "All done!"}</p>
                <div className={styles.meter}><span style={{width: `${Math.min(100, done / total * 100)}%`}}/></div>
            </section>
        </div>
    );
}
