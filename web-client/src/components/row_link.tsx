import type {ReactNode} from "react";
import {Link, type LinkProps} from "react-router-dom";
import styles from "../styles/components/row_link.module.scss";
import ChevronIcon from "./chevron_icon.tsx";

/** An outlined row that leads to the next place to go. */
export default function RowLink({icon, children, ...link}: Omit<LinkProps, "className"> & { icon: ReactNode }) {
    return (
        <Link className={styles.link} {...link}>
            {icon}
            <span>{children}</span>
            <ChevronIcon/>
        </Link>
    );
}
