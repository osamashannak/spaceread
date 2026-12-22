import {useSelect} from "downshift";
import type {ReactNode} from "react";
import styles from "../styles/components/global/dropdown.module.scss";

export interface DropdownOption<T extends string | number> {
    value: T;
    name: string;
    count?: number;
}

// A drop-down in the site's own style. The browser's built-in one opens a list we can't style.
// The button and the list are handed to `children` separately, because a list placed inside a
// sideways-scrolling row would be cut off by it. The list opens under the nearest positioned parent.
export default function Dropdown<T extends string | number>(props: {
    label: string,
    options: DropdownOption<T>[],
    value: T,
    onChange: (value: T) => void,
    buttonClassName: string,
    align?: "left" | "right",
    children: (button: ReactNode, list: ReactNode) => ReactNode
}) {
    const {label, options, value, onChange} = props;
    const selected = options.find((option) => option.value === value) ?? options[0];

    const {isOpen, highlightedIndex, getLabelProps, getToggleButtonProps, getMenuProps, getItemProps} = useSelect({
        items: options,
        itemToString: (option) => option?.name ?? "",
        itemToKey: (option) => option?.value,
        selectedItem: selected,
        onSelectedItemChange: ({selectedItem}) => {
            if (selectedItem) onChange(selectedItem.value);
        },
        // Clicking elsewhere closes the list without picking whatever was highlighted.
        stateReducer: (state, {type, changes}) => type === useSelect.stateChangeTypes.ToggleButtonBlur
            ? {...changes, selectedItem: state.selectedItem}
            : changes
    });

    const button = (
        <>
            <span {...getLabelProps()} className={styles.label}>{label}</span>
            <button type="button" {...getToggleButtonProps()} className={props.buttonClassName}>
                <span>{selected.name}</span>
                <svg className={`${styles.arrow} ${isOpen ? styles.arrowOpen : ""}`} width="16" height="16"
                     viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
            </button>
        </>
    );

    const list = (
        <ul {...getMenuProps()} className={`${styles.menu} ${props.align === "right" ? styles.alignRight : ""} ${isOpen ? "" : styles.closed}`}>
            {isOpen && options.map((option, index) => (
                <li key={option.value} {...getItemProps({item: option, index})}
                    className={`${styles.option} ${highlightedIndex === index ? styles.highlighted : ""} ${option.value === value ? styles.selected : ""}`}>
                    <span className={styles.name}>{option.name}</span>
                    {option.value === value && <svg className={styles.tick} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>}
                    {option.count !== undefined && <span className={styles.count}>{option.count}</span>}
                </li>
            ))}
        </ul>
    );

    return props.children(button, list);
}
