import type {ComponentPropsWithRef} from "react";
import {cn} from "@/lib/utils";
import styles from "./input.module.scss";

export function Input({className, ...props}: ComponentPropsWithRef<"input">) {
    return <input className={cn(styles.input, className)} {...props}/>;
}
