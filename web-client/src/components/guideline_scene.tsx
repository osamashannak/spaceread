import type {CSSProperties, ReactNode} from "react";
import styles from "../styles/components/guideline_scene.module.scss";

const BLUE = "#049ae5";
const NAVY = "#0b4a73";
// The same, but lighter in dark mode. For parts that aren't on top of another color.
const DARK = "currentColor";
const SKY = "#c9e8fb";
const YELLOW = "#ffc93c";
const CORAL = "#ff8162";
const WHITE = "#fff";
const GRAY = "#d5dfe7";
const STAR = "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z";

type Move = "pop" | "drop" | "slide" | "draw" | "close" | "swing" | "wave";

/** A part that arrives in its own way, some time after the picture comes into view. */
function Part({move, after = 0, children}: { move: Move, after?: number, children: ReactNode }) {
    return <g className={styles[move]} style={{"--after": `${after}s`} as CSSProperties}>{children}</g>;
}

const SCENES = {
    books: <>
        <Part move="drop"><rect x="92" y="246" width="216" height="40" rx="12" fill={DARK}/><path d="M124 246h18v40h-18z" fill={SKY}/></Part>
        <Part move="drop" after={0.15}><rect x="110" y="206" width="184" height="40" rx="12" fill={YELLOW}/><path d="M250 206h16v40h-16z" fill={WHITE}/></Part>
        <Part move="drop" after={0.3}><rect x="98" y="166" width="196" height="40" rx="12" fill={CORAL}/><path d="M136 166h16v40h-16z" fill={WHITE}/></Part>
        <Part move="drop" after={0.55}>
            <path d="M148 116v28c0 14 22 22 52 22s52-8 52-22v-28z" fill={DARK}/>
            <path d="m200 44 106 48-106 48L94 92z" fill={BLUE} stroke={BLUE} strokeWidth="10" strokeLinejoin="round"/>
            <Part move="swing" after={1}>
                <path d="m200 92 80 14v40" fill="none" stroke={YELLOW} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="280" cy="152" r="10" fill={YELLOW}/>
            </Part>
        </Part>
    </>,
    review: <>
        <Part move="pop">
            <path className={styles.card} d="M96 72h208a26 26 0 0 1 26 26v112a26 26 0 0 1-26 26H156l-42 36v-36H96a26 26 0 0 1-26-26V98a26 26 0 0 1 26-26z"/>
            <circle cx="112" cy="112" r="19" fill={BLUE}/>
            <path d="M146 105h96M146 122h58" stroke={GRAY} strokeWidth="9" strokeLinecap="round"/>
        </Part>
        {[0, 1, 2, 3, 4].map((star) => (
            <Part key={star} move="pop" after={0.4 + star * 0.13}><path d={STAR} fill={YELLOW} transform={`translate(${90 + star * 43} 143) scale(1.85)`}/></Part>
        ))}
        <Part move="draw" after={1.1}><path pathLength="1" d="M98 210h150" stroke={GRAY} strokeWidth="9" strokeLinecap="round"/></Part>
        <Part move="pop" after={1.35}>
            <circle cx="324" cy="78" r="32" fill={CORAL}/>
            <path d="M324 95c-26-17-17-34-7-32 4 0 6 3 7 6 1-3 3-6 7-6 10-2 19 15-7 32z" fill={WHITE}/>
        </Part>
    </>,
    pencil: <>
        <Part move="pop">
            <rect className={styles.card} x="96" y="44" width="184" height="232" rx="22"/>
            <path d="M118 44h140a22 22 0 0 1 22 22v24H96V66a22 22 0 0 1 22-22z" fill={CORAL}/>
        </Part>
        {["M122 126h130", "M122 158h112", "M122 190h126", "M122 222h54"].map((line, index) => (
            <Part key={line} move="draw" after={0.4 + index * 0.25}><path pathLength="1" d={line} stroke={index === 3 ? BLUE : GRAY} strokeWidth="10" strokeLinecap="round"/></Part>
        ))}
        <Part move="slide" after={0.9}>
            <g transform="translate(182 226) rotate(-42)">
                <path d="M0 0 34-17v34z" fill="#ffe4b8"/><path d="M0 0 12-6v12z" fill={NAVY}/>
                <path d="M34-17h116v34H34z" fill={YELLOW}/><path d="M34-6h116V6H34z" fill="#ffda75"/>
                <path d="M150-17h14v34h-14z" fill={SKY}/><path d="M164-17h12a10 10 0 0 1 10 10V7a10 10 0 0 1-10 10h-12z" fill={CORAL}/>
            </g>
        </Part>
    </>,
    accusation: <>
        <Part move="pop">
            <path className={styles.card} d="M88 56h200a26 26 0 0 1 26 26v112a26 26 0 0 1-26 26H142l-40 34v-34H88a26 26 0 0 1-26-26V82a26 26 0 0 1 26-26z"/>
            <path d="M154 98h116M154 118h74M90 166h180M90 190h104" stroke={GRAY} strokeWidth="9" strokeLinecap="round"/>
        </Part>
        <Part move="pop" after={0.4}>
            <circle cx="112" cy="108" r="27" fill={YELLOW}/>
            <path d="M112 94v15m0 12v.1" stroke={NAVY} strokeWidth="8" strokeLinecap="round"/>
        </Part>
        <Part move="drop" after={0.8}>
            <circle cx="292" cy="220" r="52" fill={CORAL} stroke={WHITE} strokeWidth="9"/>
            <path d="M268 220h48" stroke={WHITE} strokeWidth="17" strokeLinecap="round"/>
        </Part>
    </>,
    lock: <>
        <Part move="pop">
            <path className={styles.card} d="M88 56h200a26 26 0 0 1 26 26v104a26 26 0 0 1-26 26H142l-40 34v-34H88a26 26 0 0 1-26-26V82a26 26 0 0 1 26-26z"/>
            <circle cx="112" cy="106" r="25" fill={NAVY}/>
            <path d="M104 100c0-11 17-11 17 0 0 7-9 6-9 13m0 9v.1" fill="none" stroke={WHITE} strokeWidth="6" strokeLinecap="round"/>
            <path d="M154 98h116M154 118h74M90 156h170M90 180h96" stroke={GRAY} strokeWidth="9" strokeLinecap="round"/>
        </Part>
        <Part move="drop" after={0.5}>
            <Part move="close" after={1.1}><path d="M250 200v-26a32 32 0 0 1 64 0v26" fill="none" stroke={DARK} strokeWidth="15"/></Part>
            <rect x="226" y="194" width="112" height="86" rx="22" fill={YELLOW}/>
            <circle cx="282" cy="229" r="12" fill={NAVY}/><path d="M282 232v22" stroke={NAVY} strokeWidth="10" strokeLinecap="round"/>
        </Part>
    </>,
    folder: <>
        <path d="M84 126a18 18 0 0 1 18-18h54l20 22h122a18 18 0 0 1 18 18v106H84z" fill={DARK}/>
        {[{color: CORAL, turn: -9, x: 122}, {color: BLUE, turn: 7, x: 196}, {color: YELLOW, turn: -2, x: 158}].map(({color, turn, x}, index) => (
            <Part key={color} move="drop" after={0.2 + index * 0.28}>
                <g transform={`rotate(${turn} ${x + 45} 120)`}>
                    <rect className={styles.card} x={x} y={46 + index * 10} width="96" height="140" rx="12"/>
                    <path d={`M${x + 18} ${72 + index * 10}h42`} stroke={color} strokeWidth="10" strokeLinecap="round"/>
                    <path d={`M${x + 18} ${94 + index * 10}h60m-60 18h48`} stroke={GRAY} strokeWidth="7" strokeLinecap="round"/>
                </g>
            </Part>
        ))}
        <rect x="76" y="164" width="248" height="112" rx="22" fill={BLUE}/>
        <rect x="102" y="236" width="62" height="16" rx="8" fill={YELLOW}/>
    </>,
    flag: <>
        <ellipse cx="172" cy="274" rx="62" ry="12" fill={NAVY} opacity="0.18"/>
        <Part move="wave" after={0.4}><path d="M170 58c52-30 96 26 154-4v112c-58 30-102-26-154 4z" fill={CORAL}/></Part>
        <path d="M168 44v228" stroke={DARK} strokeWidth="18" strokeLinecap="round"/>
        <Part move="pop" after={0.9}>
            <circle cx="112" cy="206" r="38" fill={BLUE}/><path d="m95 207 12 12 23-25" fill="none" stroke={WHITE} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round"/>
        </Part>
    </>,
};

export type GuidelineSceneName = keyof typeof SCENES;

/** A picture that puts itself together. Only decoration. */
export function GuidelineScene({name, playing}: { name: GuidelineSceneName, playing: boolean }) {
    return (
        <svg className={`${styles.scene} ${styles[name]} ${playing ? styles.playing : ""}`} viewBox="0 0 400 320" aria-hidden="true">
            <circle className={styles.tint} cx="200" cy="164" r="146"/>
            {SCENES[name]}
        </svg>
    );
}
