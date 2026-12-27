import {createContext} from "react";

type UniversityContextProps = {
    university: string | null;
    setUniversity: (university: string) => void;
};

export const UniversityContext = createContext<UniversityContextProps>({
    university: null,
    setUniversity(): void {
    }
});
