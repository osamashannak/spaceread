import {Fragment} from "react";
import {Link} from "react-router-dom";

const INLINE_TOKEN = /(\*\*[^*]+\*\*|\[[^\]]+]\([^)]+\)|[\w.]+@[\w.]+\w)/;

/** Text with **bold** parts, [links](/address) and email addresses. */
export default function LegalInlineText({text}: { text: string }) {
    return text.split(INLINE_TOKEN).map((part, index) => {
        // Every other part is one that matched.
        if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;

        if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={index}>{part.slice(2, -2)}</strong>;
        }

        const link = /^\[(.+)]\((.+)\)$/.exec(part);
        return link
            ? <Link key={index} to={link[2]}>{link[1]}</Link>
            : <a key={index} href={`mailto:${part}`}>{part}</a>;
    });
}
