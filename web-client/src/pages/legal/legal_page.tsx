import {Fragment} from "react";
import {Link} from "react-router-dom";
import {LegalContentsAbove} from "../../components/legal_contents.tsx";
import PageMetadata from "../../components/page_metadata.tsx";
import type {LegalBlock, LegalDocument} from "../../lib/legal_document.ts";
import styles from "../../styles/pages/legal.module.scss";

const LINK_OR_EMAIL = /(\[[^\]]+]\([^)]+\)|[\w.]+@[\w.]+\w)/;

function InlineText({text}: { text: string }) {
    return text.split(LINK_OR_EMAIL).map((part, index) => {
        // Every other part is one that matched.
        if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>;

        const link = /^\[(.+)]\((.+)\)$/.exec(part);
        return link
            ? <Link key={index} to={link[2]}>{link[1]}</Link>
            : <a key={index} href={`mailto:${part}`}>{part}</a>;
    });
}

function Block({block, title}: { block: LegalBlock, title?: string }) {
    if (block.type === "list") {
        return <ol>{block.items.map((item) => <li key={item}><InlineText text={item}/></li>)}</ol>;
    }

    if (block.type === "table") {
        return (
            <table>
                <thead>
                    <tr>{block.head.map((name) => <th key={name} scope="col">{name}</th>)}</tr>
                </thead>
                <tbody>
                    {block.rows.map(([name, ...cells]) => (
                        <tr key={name}>
                            <th scope="row">{name}</th>
                            {cells.map((cell, index) => <td key={index}><InlineText text={cell}/></td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    }

    return <p>{title && <strong>{title} </strong>}<InlineText text={block.text}/></p>;
}

export function LegalPage({document, other}: { document: LegalDocument, other: LegalDocument }) {
    const {path, title, description, lastUpdated, notice, sections} = document;

    return (
        <div className={styles.page}>
            <PageMetadata title={`${title} · SpaceRead`} description={description} canonicalPath={path}/>

            <div className={styles.top}>
                <h1>{title}</h1>
                <div className={styles.meta}>
                    <span>Last updated {lastUpdated}</span>
                    <Link viewTransition to={other.path}>{other.title}</Link>
                    <button type="button" onClick={() => window.print()}>Print</button>
                </div>
                <p className={styles.notice}>{notice}</p>
                <LegalContentsAbove key={title} sections={sections}/>
            </div>

            <article>
                {sections.map((section) => (
                    <section key={section.number} id={section.number} className={styles.section}>
                        <h2>
                            <Link className={styles.number} to={`#${section.number}`}>{section.number}.</Link>{" "}
                            {section.title}
                        </h2>
                        {section.clauses.map((clause) => (
                            <div key={clause.number} id={clause.number} className={styles.clause}>
                                <Link className={styles.number} to={`#${clause.number}`}>{clause.number}</Link>
                                {clause.blocks.map((block, index) => (
                                    <Block key={index} block={block} title={index === 0 ? clause.title : undefined}/>
                                ))}
                            </div>
                        ))}
                    </section>
                ))}
            </article>
        </div>
    );
}
