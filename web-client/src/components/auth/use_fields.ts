import {useState} from "react";

type Check = (value: string) => string | undefined;

/** What someone typed into a form, and what's wrong with it. Each check gives the reason that a value can't be used. */
export function useFields<Name extends string>(checks: Record<Name, Check>, initial: Partial<Record<Name, string>> = {}) {
    const names = Object.keys(checks) as Name[];
    const [typed, setTyped] = useState<Partial<Record<Name, string>>>({});
    const [errors, setErrors] = useState<Partial<Record<Name, string>>>({});
    const values = Object.fromEntries(names.map(name => [name, typed[name] ?? initial[name] ?? ""])) as Record<Name, string>;

    const setError = (name: Name, message: string | undefined) => setErrors(current => ({...current, [name]: message}));

    /** Checks everything, and puts the cursor in the first field that needs another look. */
    const check = (form: HTMLFormElement) => {
        const found = Object.fromEntries(names.map(name => [name, checks[name](values[name])])) as Partial<Record<Name, string>>;
        setErrors(found);

        const first = names.find(name => found[name]);
        if (first) form.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
        return !first;
    };

    const field = (name: Name) => ({
        name,
        value: values[name],
        error: errors[name],
        onChange: (value: string) => {
            setTyped(current => ({...current, [name]: value}));
            setError(name, undefined);
        },
        onBlur: () => {
            // Someone who only passes by an empty field hasn't made a mistake yet.
            if (values[name] && !errors[name]) setError(name, checks[name](values[name]));
        },
    });

    return {values, field, check, setError};
}
