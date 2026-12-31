import {useEffect, useRef, useState} from "react";
import {Link} from "react-router-dom";
import styles from "../../styles/pages/schedule_maker.module.scss";
import DemoWeek from "./demo_week.tsx";
import Emoji from "./emoji.tsx";
import Icon from "./icon.tsx";
import MajorSheet from "./major_sheet.tsx";
import PassedSheet from "./passed_sheet.tsx";
import OptionSheet from "./option_sheet.tsx";
import {CATALOG_YEARS, describeCatalog} from "../../lib/schedule/catalogs.ts";
import {useClosing} from "./use_closing.ts";
import {shortDegreeName} from "../../lib/schedule/colleges.ts";
import {creditLoadNote} from "../../lib/schedule/eligibility.ts";
import {plural} from "../../lib/schedule/format.ts";
import {placeholdersOf} from "../../lib/schedule/open_courses.ts";
import {nextQuestion, reachable, type Question} from "../../lib/schedule/questions.ts";
import type {PlannerState} from "../../lib/schedule/storage.ts";
import {minorsFor, studiedDegree, tracksOf} from "../../lib/schedule/tracks.ts";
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
    /** Changes the year, and says what to ask next. */
    onSince: (year: number) => Promise<Question | null>;
    onBuild: () => void;
    onPick: () => void;
};

/** One sentence about the student, which says everything the planner needs to know. */
export default function StartScreen({term, catalog, state, ready, onChange, onSince, onBuild, onPick}: StartScreenProps) {
    const [open, setOpen] = useState<Question | null>(null);
    const [nudged, setNudged] = useState(0);
    // What to do as soon as everything is loaded.
    const [pending, setPending] = useState<"build" | "pick" | null>(null);
    // Stays the same while this is open, even when the name of the semester arrives later.
    const [when] = useState(term ? `in ${term}` : "next semester");
    const {closing, close} = useClosing(() => setOpen(null));
    const {campus, since, track, minor, passed, credits} = state;
    const major = catalog?.degrees.find(({id}) => id === state.degree);
    const degree = major && catalog && studiedDegree(major, catalog, state);
    const tracks = major ? tracksOf(major) : [];
    const minors = major && catalog ? minorsFor(major, catalog) : [];
    // Other years can have other courses, which stay ticked in case the year changes back.
    const listed = new Set(degree?.groups.flatMap(({blocks}) => blocks.flatMap((block) => [...block.courses, ...placeholdersOf(block)])));
    const finished = passed?.filter((tag) => listed.has(tag)).length;
    const load = creditLoadNote(credits);
    // The answers from last time are there before what they're about.
    const loading = !catalog && state.degree !== null;

    const question = nextQuestion(state, major, catalog);
    const ask = (wanted: Question) => setOpen(reachable(wanted, question));
    const blank = (wanted: Question, answer: string | undefined, empty: string) => (
        <button type="button" className={styles.blank} data-empty={answer === undefined} data-next={!loading && question === wanted} aria-haspopup="dialog" onClick={() => ask(wanted)}>
            <span>{answer ?? empty}</span><Icon name="down" size={16}/>
        </button>
    );

    /** Goes on, or to the first blank that's still open. */
    const next = (goal: "build" | "pick") => {
        if (question === "campus") {
            setNudged(nudged + 1);
        } else if (loading) {
            setPending(goal);
        } else if (question) {
            setOpen(question);
        } else {
            (goal === "build" ? onBuild : onPick)();
        }
    };

    const latest = useRef(next);
    latest.current = next;
    useEffect(() => {
        if (catalog && pending) {
            setPending(null);
            latest.current(pending);
        }
    }, [catalog, pending]);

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
                    <p>since {blank("since", since ? describeCatalog(since) : undefined, "which year")}</p>
                    <p>studying {blank("major", loading ? "…" : major && shortDegreeName(major.name), "your major")}</p>
                    {(tracks.length > 0 || (loading && track !== null)) && <p>specializing in {blank("track", track === "" ? "not decided yet" : track ?? undefined, "which part")}</p>}
                    {(minors.length > 0 || (loading && minor !== null)) && <p>with a minor in {blank("minor", minor === "" ? "not decided yet" : minor ?? undefined, "which subject")}</p>}
                    <p>I've finished {blank("passed", loading ? "…" : finished === undefined ? undefined : finished ? plural(finished, "course") : "nothing yet", "these courses")}</p>
                    <p>
                        and want to register
                        <span className={styles.stepper}>
                            <button type="button" aria-label="Fewer credits" disabled={credits <= LOWEST} onClick={() => onChange({credits: credits - 1})}><Icon name="minus" size={18}/></button>
                            <strong key={credits} aria-live="polite">{credits}</strong>
                            <button type="button" aria-label="More credits" disabled={credits >= HIGHEST} onClick={() => onChange({credits: credits + 1})}><Icon name="plus" size={18}/></button>
                        </span>
                        credits {when}.
                    </p>
                </div>
                <p className={styles.load}>{load && `${load === "below_normal" ? "Under 12" : "Over 19"} usually needs approval.`}</p>

                <button type="button" className={styles.buildButton} data-busy={pending !== null} onClick={() => next("build")}>
                    {pending ? "One moment…" : ready ? "Back to my week" : <><Emoji code="1fa84" size={26}/>Build my week</>}
                </button>
                {/* Keeps its space, so nothing moves when another answer brings it back. */}
                <button type="button" className={styles.pickButton} data-hidden={ready} onClick={() => next("pick")}>I'll pick my own courses</button>
            </div>

            <div className={styles.demo}><DemoWeek/></div>

            {/* The menu has these links too. The credit for the emojis is only here. */}
            <div className={styles.about}>
                Made by students. Not affiliated with any university. Emojis by <a href="https://github.com/jdecked/twemoji" target="_blank" rel="noreferrer">Twemoji</a>.{" "}
                <a href="https://instagram.com/uaeu.space" target="_blank" rel="noreferrer">Instagram</a> · <Link to="/terms-of-service">Terms</Link> · <Link to="/privacy">Privacy</Link> · <Link to="/guidelines">Guidelines</Link>
            </div>

            {open === "since" && (
                <OptionSheet title="When did you join UAEU?" picked={since} closing={closing} onClose={close}
                             options={CATALOG_YEARS.map((year, i) => ({value: year, label: `${describeCatalog(year)}${i === CATALOG_YEARS.length - 1 ? " or earlier" : ""}`}))}
                             onPick={async (year) => setOpen(await onSince(year))}/>
            )}
            {open === "major" && catalog && (
                <MajorSheet degrees={catalog.degrees} degree={major} closing={closing} onClose={close}
                            onPick={(picked) => {
                                if (picked.id === state.degree) {
                                    close();
                                } else {
                                    // Another degree has other courses to tick, so that's the next question.
                                    const changes = {degree: picked.id, track: null, minor: null, passed: null};
                                    onChange(changes);
                                    setOpen(nextQuestion({...state, ...changes}, picked, catalog));
                                }
                            }}/>
            )}
            {open === "track" && (
                <OptionSheet title="Which concentration?" picked={track} closing={closing} onClose={close}
                             options={[...tracks.map(({name}) => ({value: name, label: name})), {value: "", label: "I haven't decided yet"}]}
                             onPick={(name) => {
                                 onChange({track: name});
                                 setOpen(nextQuestion({...state, track: name}, major, catalog));
                             }}/>
            )}
            {open === "minor" && (
                <OptionSheet title="Which minor?" picked={minor} closing={closing} onClose={close}
                             options={[{value: "", label: "I haven't decided yet"}, ...minors.map(({name}) => ({value: name, label: name}))]}
                             onPick={(name) => {
                                 onChange({minor: name});
                                 setOpen(nextQuestion({...state, minor: name}, major, catalog));
                             }}/>
            )}
            {open === "passed" && catalog && degree && (
                <PassedSheet degree={degree} catalog={catalog} passed={passed} onChange={(courses) => onChange({passed: courses})} closing={closing} onClose={close}/>
            )}
        </section>
    );
}
