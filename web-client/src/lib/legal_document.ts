// The terms and the privacy policy are written as text with a few marks, and shown as numbered clauses:
//
//   # Title             starts a section, "4."
//   (an empty line)     starts a clause, "4.2"
//   **Title.** Text     gives a clause a bold lead-in (inline **bold** also works)
//   - Item              is lettered, so it can be cited as "4.2(a)"
//   | A | B | C         is a table row, and the first one is the heading
//   [text](/address)    is a link
//
// State rules, rights and what people must be told. Leave out how the site works inside, what it can't do and why.
//
// The numbers are part of the page's addresses, like /terms-of-service#4.2. So add a section or clause after the
// others where possible: anything after it gets a new number.
export type LegalBlock =
    | { type: "paragraph", text: string }
    | { type: "list", items: string[] }
    | { type: "table", head: string[], rows: string[][] };

export interface LegalClause {
    number: string;
    title: string;
    blocks: LegalBlock[];
}

export interface LegalSection {
    id: string;
    number: string;
    title: string;
    clauses: LegalClause[];
}

export interface LegalDocument {
    path: string;
    title: string;
    description: string;
    lastUpdated: string;
    notice: string;
    sections: LegalSection[];
}

export function parseLegalText(source: string): LegalSection[] {
    const sections: LegalSection[] = [];

    for (const part of source.trim().split(/\n\s*\n/)) {
        if (part.startsWith("# ")) {
            const number = String(sections.length + 1);
            sections.push({id: number, number, title: part.slice(2).trim(), clauses: []});
            continue;
        }

        const section = sections[sections.length - 1];
        const title = /^\*\*(.+?)\*\*\s*/.exec(part);
        section.clauses.push({
            number: `${section.number}.${section.clauses.length + 1}`,
            title: title?.[1] ?? "",
            blocks: parseBlocks(title ? part.slice(title[0].length) : part)
        });
    }

    return sections;
}

function parseBlocks(text: string): LegalBlock[] {
    const blocks: LegalBlock[] = [];

    for (const line of text.split("\n")) {
        const last = blocks[blocks.length - 1];

        if (line.startsWith("- ")) {
            const item = line.slice(2).trim();
            if (last?.type === "list") last.items.push(item);
            else blocks.push({type: "list", items: [item]});
        } else if (line.startsWith("| ")) {
            const cells = line.slice(2).replace(/\s*\|\s*$/, "").split(" | ").map((cell) => cell.trim());
            if (last?.type === "table") last.rows.push(cells);
            else blocks.push({type: "table", head: cells, rows: []});
        } else {
            blocks.push({type: "paragraph", text: line.trim()});
        }
    }

    return blocks;
}
