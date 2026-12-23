import {useState} from "react";
import {Link} from "react-router-dom";
import styles from "../../styles/pages/schedule_maker.module.scss";
import DemoWeek from "./demo_week.tsx";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import MajorSheet from "./major_sheet.tsx";
import PassedSheet from "./passed_sheet.tsx";
import SinceSheet from "./since_sheet.tsx";
import {describeCatalog} from "../../lib/schedule/catalogs.ts";
import {useClosing} from "./use_closing.ts";
import {shortDegreeName} from "../../lib/schedule/colleges.ts";
import {creditLoadNote} from "../../lib/schedule/eligibility.ts";
import {plural} from "../../lib/schedule/format.ts";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import type {DegreeCatalog} from "../../typed/degree.ts";

const LOWEST = 3;
// The most that UAEU allows.
const HIGHEST = 22;

type StartScreenProps = {
    term: string;
    /** Missing while it loads. */
    catalog: DegreeCatalog | undefined;
    state: PlannerState;
    /** Whether there is a week for exactly these answers. */
    ready: boolean;
    onChange: (changes: Partial<PlannerState>) => void;
    /** Changes the year, and says whether it had the same major. */
    onSince: (year: number) => Promise<boolean>;
    onBuild: () => void;
    onPick: () => void;
};

/** One sentence about the student, which says everything the planner needs to know. */
export default function StartScreen({term, catalog, state, ready, onChange, onSince, onBuild, onPick}: StartScreenProps) {
    const [open, setOpen] = useState<"major" | "since" | "passed" | null>(null);
    const [nudged, setNudged] = useState(0);
    const {closing, close} = useClosing(() => setOpen(null));
    const {campus, since, passed, credits} = state;
    const degree = catalog?.degrees.find(({id}) => id === state.degree);
    // Other years can have other courses, which stay ticked in case the year changes back.
    const listed = new Set(degree?.groups.flatMap(({blocks}) => blocks.flatMap(({courses}) => courses)));
    const finished = passed?.filter((tag) => listed.has(tag)).length;
    const load = creditLoadNote(credits);

    /** Goes on, or to the first blank that's still open. */
    const next = (go: () => void) => {
        if (!campus) {
            setNudged(nudged + 1);
        } else if (!since) {
            setOpen("since");
        } else if (!degree) {
            setOpen("major");
        } else if (!passed) {
            setOpen("passed");
        } else {
            go();
        }
    };

    return (
        <section className={styles.start}>
            <div className={styles.pitch}>
                <h1>Schedule planner</h1>
                <h2>Your next semester, sorted</h2>
                <div className={styles.sentence}>
                    <p>
                        I'm a
                        <span key={nudged} className={styles.switch} role="group" aria-label="Female or male" data-next={!campus} data-nudged={nudged > 0 && !campus}>
                            {(["female", "male"] as const).map((option) => (
                                <button key={option} type="button" aria-pressed={campus === option} onClick={() => campus !== option && onChange({campus: option})}>{option}</button>
                            ))}
                        </span>
                        student
                    </p>
                    <p>
                        since
                        <button type="button" className={styles.blank} data-empty={!since} data-next={Boolean(campus) && !since} aria-haspopup="dialog" onClick={() => setOpen("since")}>
                            {since ? describeCatalog(since) : "which year"}<Icon name="down" size={16}/>
                        </button>
                    </p>
                    <p>
                        studying
                        <button type="button" className={styles.blank} data-empty={!degree} data-next={Boolean(campus && since) && !degree} aria-haspopup="dialog" onClick={() => setOpen(since ? "major" : "since")}>
                            {degree ? shortDegreeName(degree.name) : "your major"}<Icon name="down" size={16}/>
                        </button>
                    </p>
                    <p>
                        I've finished
                        <button type="button" className={styles.blank} data-empty={!passed} data-next={Boolean(campus && degree && since) && !passed} aria-haspopup="dialog" onClick={() => setOpen(!since ? "since" : degree ? "passed" : "major")}>
                            {!passed ? "these courses" : finished ? plural(finished, "course") : "nothing yet"}<Icon name="down" size={16}/>
                        </button>
                    </p>
                    <p>
                        and want to register
                        <span className={styles.stepper}>
                            <button type="button" aria-label="Fewer credits" disabled={credits <= LOWEST} onClick={() => onChange({credits: credits - 1})}><Icon name="minus" size={18}/></button>
                            <strong key={credits} aria-live="polite">{credits}</strong>
                            <button type="button" aria-label="More credits" disabled={credits >= HIGHEST} onClick={() => onChange({credits: credits + 1})}><Icon name="plus" size={18}/></button>
                        </span>
                        credits{term && ` in ${term}`}.
                    </p>
                </div>
                <p className={styles.load}>{load && `${load === "below_normal" ? "Under 12" : "Over 19"} usually needs approval.`}</p>

                <button type="button" className={styles.buildButton} onClick={() => next(onBuild)}>
                    {ready ? "Back to my week" : <><Emoji code="1fa84" size={26}/>Build my week</>}
                </button>
                {/* Keeps its space, so nothing moves when another answer brings it back. */}
                <button type="button" className={styles.pickButton} data-hidden={ready} onClick={() => next(onPick)}>I'll pick my own courses</button>
            </div>

            <div className={styles.demo}><DemoWeek/></div>

            {/* The rest of the site has this next to the page, where the week needs the space. */}
            <div className={styles.about} role="contentinfo">
                Made by students. Not affiliated with any university. Emojis by <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noreferrer">Twemoji</a>.{" "}
                <a href="https://instagram.com/uaeu.space" target="_blank" rel="noreferrer">Instagram</a> · <Link to="/terms-of-service">Terms</Link> · <Link to="/privacy">Privacy</Link>
            </div>

            {open === "major" && catalog && (
                <MajorSheet degrees={catalog.degrees} degree={degree} closing={closing} onClose={close}
                            onPick={({id}) => {
                                if (id === state.degree) {
                                    close();
                                } else {
                                    // Another degree has other courses to tick, so that's the next question.
                                    onChange({degree: id, passed: null});
                                    setOpen("passed");
                                }
                            }}/>
            )}
            {open === "since" && (
                <SinceSheet since={since} closing={closing} onClose={close} onPick={async (year) => {
                    if (year === since) {
                        close();
                    } else {
                        const found = await onSince(year);
                        setOpen(!found ? "major" : passed ? null : "passed");
                    }
                }}/>
            )}
            {open === "passed" && catalog && degree && (
                <PassedSheet degree={degree} catalog={catalog} passed={passed} onChange={(courses) => onChange({passed: courses})} closing={closing} onClose={close}/>
            )}
        </section>
    );
}
