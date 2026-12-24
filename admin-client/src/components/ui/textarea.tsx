import type {ComponentPropsWithRef} from "react";
import {cn} from "@/lib/utils";
import styles from "./input.module.scss";

export function Textarea({className, ...props}: ComponentPropsWithRef<"textarea">) {
    return <textarea className={cn(styles.input, className)} {...props}/>;
}
