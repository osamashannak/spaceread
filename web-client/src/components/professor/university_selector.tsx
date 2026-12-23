import styles from "../../styles/pages/professor.module.scss";
import {useContext} from "react";
import {UniversityContext} from "../../pages/professor_lookup.tsx";
import {universities} from "../../lib/universities.ts";

// Every university stays listed as a chip; choosing one only moves the selection.
export default function UniversitySelector() {

    const {university, setUniversity} = useContext(UniversityContext);

    return (
        <div className={styles.universityChips} role="group" aria-label="University">
            {universities.map((item) => {
                const selected = university === item.name;

                return (
                    <button
                        type="button"
                        key={item.name}
                        title={item.name}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => setUniversity(item.name)}
                        aria-pressed={selected}
                        className={`${styles.universityChip} ${selected ? styles.universityChipSelected : ""}`}>
                        <span className={`${styles.universityChipLogo} ${styles[`${item.accent}Logo`] ?? ""}`}>
                            <img src={item.image} alt="" width={20} height={20} decoding="sync"/>
                        </span>
                        <span className={styles.universityChipName}>{item.shortName}</span>
                        {item.isNew ? <span className={styles.universityChipNew}>New</span> : null}
                    </button>
                );
            })}
        </div>
    )

}
