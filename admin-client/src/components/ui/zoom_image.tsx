import {type ComponentPropsWithoutRef, useEffect, useRef, useState} from "react";
import {X} from "lucide-react";
import {cn} from "@/lib/utils";
import styles from "./zoom_image.module.scss";

type ZoomImageProps = ComponentPropsWithoutRef<"img"> & { alt: string; src: string };

/** A picture that opens large over the page. The children, such as a badge, go on top of the small one. */
export function ZoomImage({className, children, ...image}: ZoomImageProps) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button aria-label={`${image.alt}, open larger`} className={cn(styles.trigger, className)} type="button" onClick={event => {
                // The picture may be inside a row that opens something else.
                event.stopPropagation();
                setOpen(true);
            }}>
                <img {...image}/>
                {children}
            </button>
            {open && <Viewer alt={image.alt} referrerPolicy={image.referrerPolicy} src={image.src} onClose={() => setOpen(false)}/>}
        </>
    );
}

function Viewer({onClose, ...image}: ZoomImageProps & { onClose: () => void }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);

    return (
        <dialog
            aria-label={image.alt}
            className={styles.viewer}
            ref={ref}
            onCancel={event => {
                event.preventDefault();
                onClose();
            }}
            onClick={event => {
                event.stopPropagation();
                onClose();
            }}
        >
            <img {...image}/>
            <button aria-label="Close" type="button"><X size={20}/></button>
        </dialog>
    );
}
