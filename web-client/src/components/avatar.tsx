import styles from "../styles/components/avatar.module.scss";
import {PersonIcon} from "./account_icons.tsx";

/** The first letter of the account's name. Without a name, a person. */
export default function Avatar({username, size}: { username: string, size: number }) {
    return (
        <span className={styles.avatar} style={{fontSize: size * 0.45, height: size, width: size}} aria-hidden="true">
            {username ? username[0].toUpperCase() : <PersonIcon size={size * 0.58}/>}
        </span>
    );
}
