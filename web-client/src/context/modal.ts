import {ComponentType, createContext, useContext} from "react";

// Every modal gets this from ModalProvider.
export type ModalProps = {
    onClose: () => void;
};

type ModalContextProps = {
    openModal: <P extends ModalProps>(
        Component: ComponentType<P>,
        props: Omit<P, "onClose">
    ) => void;
    closeModal: () => void;
};

export const ModalContext = createContext<ModalContextProps | undefined>(undefined);

export function useModal() {
    const ctx = useContext(ModalContext);
    if (!ctx) throw new Error("useModal must be used within ModalProvider");
    return ctx;
}
