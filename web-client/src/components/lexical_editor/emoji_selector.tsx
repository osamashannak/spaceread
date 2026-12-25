import wrapperStyles from "../../styles/components/professor/review_form.module.scss";
import styles from "../../styles/components/global/emoji_selector.module.scss";
import {useLexicalComposerContext} from "@lexical/react/LexicalComposerContext";
import {$createTextNode, $insertNodes, type LexicalEditor, TextNode} from "lexical";
import {$createEmojiNode, EmojiNode, fitEmojiWidth} from "./emoji_node.ts";
import {type WheelEvent, useEffect, useMemo, useState} from "react";
import {findFirstPicture, getEmojiUrl} from "../../lib/emoji.ts";
import {hasSystemEmoji} from "../../lib/system_emoji.ts";
import Emoji from "../emoji.tsx";
import {type PickerData, type PickerGroup, readPickerData, searchEmojis, SKIN_TONES, withSkinTone} from "../../lib/emoji_picker.ts";

const PAGE_SIZE = 96;
const SKIN_TONE_KEY = "emoji_skin_tone";

function findAndTransformEmoji(node: TextNode): null | TextNode {
    const text = node.getTextContent();
    const match = findFirstPicture(text);

    if (!match) {
        return null;
    }

    let targetNode;

    if (match.index === 0) {
        [targetNode] = node.splitText(match.endIndex);
    } else {
        [, targetNode] = node.splitText(match.index, match.endIndex);
    }

    const emojiNode = $createEmojiNode({
        emoji: match.emoji,
        imageUrl: getEmojiUrl(match.emoji),
    });
    const nextNode = targetNode.getNextSibling();

    targetNode.replace(emojiNode);

    return nextNode instanceof TextNode ? nextNode : null;
}

function textNodeTransform(node: TextNode): void {
    let targetNode: TextNode | null = node;

    while (targetNode !== null) {
        if (!targetNode.isSimpleText()) {
            return;
        }

        targetNode = findAndTransformEmoji(targetNode);
    }
}

function useEmojis(editor: LexicalEditor): void {
    useEffect(() => {
        if (!editor.hasNodes([EmojiNode])) {
            throw new Error('EmojisPlugin: EmojiNode not registered on editor');
        }

        const removeTransform = editor.registerNodeTransform(TextNode, textNodeTransform);
        const removeListener = editor.registerMutationListener(EmojiNode, mutations => {
            for (const [key, mutation] of mutations) {
                const element = mutation === "destroyed" ? null : editor.getElementByKey(key);
                if (element) fitEmojiWidth(element);
            }
        });

        return () => {
            removeTransform();
            removeListener();
        };
    }, [editor]);
}

function stopWheelPropagation(event: WheelEvent<HTMLDivElement>) {
    const body = event.currentTarget;
    const atTop = body.scrollTop <= 0;
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight <= 1;

    if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
    }

    event.stopPropagation();
}

export default function EmojiSelector(props: {open?: boolean}) {
    const [editor] = useLexicalComposerContext();
    const [groups, setGroups] = useState<PickerGroup[] | null>(null);
    const [query, setQuery] = useState("");
    const [activeGroup, setActiveGroup] = useState(0);
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [skinTone, setSkinTone] = useState(() => localStorage.getItem(SKIN_TONE_KEY) ?? "");
    const [choosingTone, setChoosingTone] = useState(false);
    const open = props.open ?? false;

    useEmojis(editor);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [activeGroup, query]);

    useEffect(() => {
        if (!open || groups) return;

        let cancelled = false;

        import("../../generated/emoji_picker.json").then(module => {
            if (!cancelled) setGroups(readPickerData(module.default as PickerData));
        });

        return () => {
            cancelled = true;
        };
    }, [groups, open]);

    const foundEmojis = useMemo(() => {
        if (!groups) return [];

        return query.trim() ? searchEmojis(groups, query) : groups[activeGroup].emojis;
    }, [activeGroup, groups, query]);

    const visibleEmojis = foundEmojis.slice(0, visibleCount);

    function insertEmoji(emoji: string) {
        editor.update(() => {
            $insertNodes([hasSystemEmoji(emoji) ? $createTextNode(emoji) : $createEmojiNode({emoji, imageUrl: getEmojiUrl(emoji)})]);

            editor.blur();
        });
    }

    function chooseSkinTone(tone: string) {
        localStorage.setItem(SKIN_TONE_KEY, tone);
        setSkinTone(tone);
        setChoosingTone(false);
    }

    if (!open) {
        return null;
    }

    return (
        <div
            className={`${wrapperStyles.emojiSelector} ${wrapperStyles.selectorOpen}`}
            onClick={(e) => {
                e.stopPropagation();
            }}
        >
            <aside aria-label="Emoji picker" className={styles.picker}>
                <form className={styles.searchForm} onSubmit={event => event.preventDefault()}>
                    <input
                        className={styles.searchInput}
                        maxLength={50}
                        onChange={event => setQuery(event.target.value)}
                        placeholder="Search emoji"
                        type="search"
                        value={query}
                    />
                    <button
                        aria-expanded={choosingTone}
                        aria-label="Skin tone"
                        className={styles.categoryButton}
                        onClick={() => setChoosingTone(choosing => !choosing)}
                        title="Skin tone"
                        type="button"
                    >
                        <Emoji emoji={withSkinTone("✋", skinTone)} size={22}/>
                    </button>
                </form>

                {choosingTone && (
                    <div aria-label="Skin tone" className={styles.skinTones} role="group">
                        {SKIN_TONES.map(({tone, name}) => (
                            <button
                                aria-label={name}
                                aria-pressed={tone === skinTone}
                                className={`${styles.categoryButton} ${tone === skinTone ? styles.categoryButtonActive : ""}`}
                                key={name}
                                onClick={() => chooseSkinTone(tone)}
                                title={name}
                                type="button"
                            >
                                <Emoji emoji={withSkinTone("✋", tone)} size={22}/>
                            </button>
                        ))}
                    </div>
                )}

                {groups ? (
                    <>
                        <div className={styles.categoryTabs} role="tablist" aria-label="Emoji categories">
                            {groups.map(({name, emojis}, index) => (
                                <button
                                    aria-label={name}
                                    aria-selected={activeGroup === index}
                                    className={`${styles.categoryButton} ${activeGroup === index ? styles.categoryButtonActive : ""}`}
                                    key={name}
                                    onClick={() => {
                                        setQuery("");
                                        setActiveGroup(index);
                                    }}
                                    role="tab"
                                    title={name}
                                    type="button"
                                >
                                    <Emoji emoji={emojis[0].emoji} size={22} lazy/>
                                </button>
                            ))}
                        </div>

                        <div
                            className={styles.body}
                            onScroll={event => {
                                const body = event.currentTarget;
                                const distanceFromBottom = body.scrollHeight - body.scrollTop - body.clientHeight;

                                if (distanceFromBottom < 120 && visibleCount < foundEmojis.length) {
                                    setVisibleCount(count => Math.min(count + PAGE_SIZE, foundEmojis.length));
                                }
                            }}
                            onWheel={stopWheelPropagation}
                        >
                            {visibleEmojis.length > 0 ? (
                                <div className={styles.grid}>
                                    {visibleEmojis.map(({emoji, name}) => (
                                        <button
                                            aria-label={name}
                                            className={styles.emojiButton}
                                            key={emoji}
                                            onClick={() => insertEmoji(withSkinTone(emoji, skinTone))}
                                            onMouseDown={event => event.preventDefault()}
                                            title={name}
                                            type="button"
                                        >
                                            <Emoji emoji={withSkinTone(emoji, skinTone)} size={24} lazy/>
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <div className={styles.state}>No emojis found</div>
                            )}
                        </div>
                    </>
                ) : (
                    <div className={styles.state}>Loading emojis</div>
                )}
            </aside>
        </div>
    )

}
