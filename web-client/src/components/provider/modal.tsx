import {ComponentType, ReactNode, useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ModalContext, ModalProps} from "../../context/modal.ts";

export function ModalProvider({ children }: { children: ReactNode }) {
    const [modal, setModal] = useState<{
        Component: ComponentType<ModalProps>;
        props: object;
    } | null>(null);

    const scrollPosition = useRef(0);
    const prevStyles = useRef<Map<HTMLElement, Partial<CSSStyleDeclaration>>>(new Map());

    const openModal = <P extends ModalProps>(Component: ComponentType<P>, props: Omit<P, "onClose">) => {
        // The rest of its props are in `props`, checked against the component above.
        setModal({ Component: Component as ComponentType<ModalProps>, props });
    };

    const closeModal = () => setModal(null);

    useEffect(() => {
        if (!modal) return;

        scrollPosition.current = window.scrollY;

        const html = document.documentElement;
        const body = document.body;
        const elements = [html, body];

        const savedStyles = prevStyles.current;

        // Save previous inline styles
        elements.forEach(el => {
            savedStyles.set(el, {
                overflow: el.style.overflow,
                marginRight: el.style.marginRight,
                overscrollBehaviorY: el.style.overscrollBehaviorY,
            });
        });

        // Apply modal-specific styles
        const scrollBarWidth = window.innerWidth - html.clientWidth;
        html.style.overflow = "hidden";
        html.style.overscrollBehaviorY = "none";
        html.style.marginRight = `${scrollBarWidth}px`;

        return () => {
            // Restore previous styles
            elements.forEach(el => {
                const prev = savedStyles.get(el);
                if (prev) {
                    if ("overflow" in prev) el.style.overflow = prev.overflow || "";
                    if ("marginRight" in prev) el.style.marginRight = prev.marginRight || "";
                    if ("overscrollBehaviorY" in prev) el.style.overscrollBehaviorY = prev.overscrollBehaviorY || "";
                }
            });

            window.scrollTo(0, scrollPosition.current || 0);
        };
    }, [modal]);

    return (
        <ModalContext.Provider value={{ openModal, closeModal }}>
            {children}

            {modal &&
                createPortal(
                    <modal.Component {...modal.props} onClose={closeModal} />,
                    document.body
                )}
        </ModalContext.Provider>
    );
}
