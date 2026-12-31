import {Link} from "react-router-dom";
import {LegalContentsAbove} from "../../components/legal_contents.tsx";
import LegalInlineText from "../../components/legal_inline_text.tsx";
import PageMetadata from "../../components/page_metadata.tsx";
import type {LegalBlock, LegalDocument} from "../../lib/legal_document.ts";
import styles from "../../styles/pages/legal.module.scss";

function Block({block, title}: { block: LegalBlock, title?: string }) {
    if (block.type === "list") {
        return (
            <>
                {title && <p><strong>{title}</strong></p>}
                <ol>{block.items.map((item) => <li key={item}><LegalInlineText text={item}/></li>)}</ol>
            </>
        );
    }

    if (block.type === "table") {
        return (
            <>
                {title && <p><strong>{title}</strong></p>}
                <table>
                    <thead>
                        <tr>{block.head.map((name) => <th key={name} scope="col">{name}</th>)}</tr>
                    </thead>
                    <tbody>
                        {block.rows.map(([name, ...cells]) => (
                            <tr key={name}>
                                <th scope="row">{name}</th>
                                {cells.map((cell, index) => <td key={index}><LegalInlineText text={cell}/></td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </>
        );
    }

    return <p>{title && <strong>{title} </strong>}<LegalInlineText text={block.text}/></p>;
}

export function LegalPage({document, others}: { document: LegalDocument, others: { path: string, title: string }[] }) {
    const {path, title, description, lastUpdated, notice, sections} = document;

    return (
        <div className={styles.page}>
            <PageMetadata title={`${title} · SpaceRead`} description={description} canonicalPath={path}/>

            <div className={styles.top}>
                <h1>{title}</h1>
                <div className={styles.meta}>
                    <span>Last updated {lastUpdated}</span>
                    {others.map((other) => (
                        <Link key={other.path} viewTransition to={other.path}>{other.title}</Link>
                    ))}
                    <button type="button" onClick={() => window.print()}>Print</button>
                </div>
                <p className={styles.notice}><LegalInlineText text={notice}/></p>
                <LegalContentsAbove key={title} sections={sections}/>
            </div>

            <article>
                {sections.map((section) => (
                    <section key={section.id} id={section.id} className={styles.section}>
                        <h2>
                            <Link className={styles.number} to={`#${section.id}`}>{section.number}.</Link>{" "}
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
