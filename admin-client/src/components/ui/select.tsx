import type {ComponentPropsWithRef} from "react";
import {cn} from "@/lib/utils";
import styles from "./input.module.scss";

export type SelectOption<V extends string = string> = { value: V; label: string };

type SelectProps<V extends string> = Omit<ComponentPropsWithRef<"select">, "value" | "onChange"> & {
    value: V;
    options: readonly SelectOption<V>[];
    onValue: (value: V) => void;
};

export function Select<V extends string>({className, options, value, onValue, ...props}: SelectProps<V>) {
    return (
        <select className={cn(styles.input, styles.select, className)} value={value} onChange={event => onValue(event.target.value as V)} {...props}>
            {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
    );
}
