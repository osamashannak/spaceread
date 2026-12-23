import styles from "../../styles/pages/schedule_maker.module.scss";
import Icon from "./icon.tsx";
import Sheet from "./sheet.tsx";
import {CATALOG_YEARS, describeCatalog} from "../../lib/schedule/catalogs.ts";

type SinceSheetProps = {
    since: number | null;
    onPick: (year: number) => void;
    closing: boolean;
    onClose: () => void;
};

/** Asks for the year a student started, since each one has its own requirements. */
export default function SinceSheet({since, onPick, closing, onClose}: SinceSheetProps) {
    return (
        <Sheet title="When did you start?" subtitle="Degree Works calls it your catalog year" closing={closing} onClose={onClose}>
            <div className={styles.options} role="group" aria-label="Year">
                {CATALOG_YEARS.map((year, i) => (
                    <button key={year} type="button" className={styles.option} aria-pressed={year === since} onClick={() => onPick(year)}>
                        <span className={styles.mark}><Icon name="check" size={14}/></span>
                        {describeCatalog(year)}{i === CATALOG_YEARS.length - 1 && " or earlier"}
                    </button>
                ))}
            </div>
        </Sheet>
    );
}
