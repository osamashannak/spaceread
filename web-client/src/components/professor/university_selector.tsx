import {useContext} from "react";
import {UniversityContext} from "../../pages/professor_lookup.tsx";
import {universities} from "../../lib/universities.ts";
import styles from "../../styles/pages/search_page.module.scss";

// Every university stays in view; choosing one changes the search and the list below it.
export default function UniversitySelector() {
    const {university, setUniversity} = useContext(UniversityContext);

    return (
        <div className={styles.universities} role="group" aria-label="University">
            {universities.map(({name, shortName, image, accent}) => (
                <button key={name} type="button" title={name} aria-pressed={university === name}
                        onMouseDown={(event) => event.preventDefault()} onClick={() => setUniversity(name)}>
                    <span className={`${styles.logo} ${accent === "aus" ? styles.ausLogo : ""}`}>
                        <img src={image} alt="" width={22} height={22} decoding="sync"/>
                    </span>
                    {shortName}
                </button>
            ))}
        </div>
    );
}
