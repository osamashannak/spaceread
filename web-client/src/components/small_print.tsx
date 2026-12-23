import {Link} from "react-router-dom";
import styles from "../styles/components/global/small_print.module.scss";

export default function SmallPrint() {
    return (
        <div className={styles.smallPrint}>
            <p>
                <span>© {new Date().getFullYear()} SpaceRead</span>
                <span className={styles.dot}> · </span>
                <span>Not affiliated with any university</span>
            </p>
            <ul>
                <li><Link to="/terms-of-service">Terms</Link></li>
                <li><Link to="/privacy">Privacy</Link></li>
                <li><a href="https://github.com/Am4nso/uaeu-space" rel="noreferrer" target="_blank">Source code</a></li>
                <li><a href="https://github.com/jdecked/twemoji" rel="noreferrer" target="_blank">Emojis by Twemoji</a></li>
            </ul>
        </div>
    );
}
