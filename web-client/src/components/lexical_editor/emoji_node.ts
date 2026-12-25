/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {EditorConfig, LexicalNode, NodeKey, SerializedTextNode, Spread,} from 'lexical';
import {TextNode} from 'lexical';

// How wide an emoji is in the editor, in em. The same as in a posted review.
const EMOJI_WIDTH = 1.2;

export type SerializedEmojiNode = Spread<
    {
        emojiUrl: string,
        emojiText: string,
    },
    SerializedTextNode
>;

export class EmojiNode extends TextNode {
    __emojiURL: string;
    __emojiText: string;

    static getType(): string {
        return 'emoji';
    }

    static clone(node: EmojiNode): EmojiNode {
        return new EmojiNode(node.__emojiURL, node.__emojiText, node.__key);
    }

    constructor(url: string, text: string, key?: NodeKey) {
        super(text, key);
        this.__emojiText = text;
        this.__emojiURL = url;
    }

    createDOM(config: EditorConfig): HTMLElement {
        const dom = document.createElement('span');
        const inner = super.createDOM(config);

        applyEmojiWrapperStyle(dom, this.__emojiURL, this.__emojiText);
        applyEmojiTextStyle(inner);
        dom.appendChild(inner);
        return dom;
    }

    updateDOM(
        prevNode: TextNode,
        dom: HTMLElement,
        config: EditorConfig,
    ): boolean {
        const inner = dom.firstChild;
        if (inner === null) {
            return true;
        }

        super.updateDOM(prevNode, inner as HTMLElement, config);
        applyEmojiWrapperStyle(dom, this.__emojiURL, this.__emojiText);
        applyEmojiTextStyle(inner as HTMLElement);
        return false;
    }

    static importJSON(serializedNode: SerializedEmojiNode): EmojiNode {
        const node = $createEmojiNode({
            imageUrl: serializedNode.emojiUrl,
            emoji: serializedNode.emojiText,
        });
        node.setFormat(serializedNode.format);
        node.setDetail(serializedNode.detail);
        node.setMode(serializedNode.mode);
        node.setStyle(serializedNode.style);
        return node;
    }

    exportJSON(): SerializedEmojiNode {
        return {
            ...super.exportJSON(),
            emojiText: this.__emojiText,
            emojiUrl: this.__emojiURL,
            type: 'emoji'
        };
    }
}

function applyEmojiWrapperStyle(dom: HTMLElement, imageUrl: string, emojiText: string): void {
    dom.setAttribute('aria-label', emojiText);
    dom.setAttribute('data-emoji', 'true');
    dom.setAttribute('role', 'img');

    dom.style.backgroundImage = `url(${imageUrl})`;
    dom.style.backgroundPosition = 'center center';
    dom.style.backgroundRepeat = 'no-repeat';
    dom.style.backgroundSize = `${EMOJI_WIDTH}em`;
    dom.style.caretColor = 'var(--color-text)';
    dom.style.color = 'transparent';
    dom.style.margin = '0 .075em';
}

function applyEmojiTextStyle(dom: HTMLElement): void {
    dom.style.caretColor = 'var(--color-text)';
    dom.style.color = 'transparent';
    dom.style.setProperty('-webkit-text-fill-color', 'transparent');
}

/**
 * Gives an emoji in the editor the width of its picture. The invisible text under the picture is drawn with the
 * device's own emojis, which can be wider, and much wider if the device doesn't know the emoji.
 */
export function fitEmojiWidth(dom: HTMLElement): void {
    const text = dom.firstElementChild as HTMLElement | null;
    if (text === null) return;

    dom.style.padding = '';
    text.style.fontSize = '';
    text.style.lineHeight = '';

    const width = text.getBoundingClientRect().width / parseFloat(getComputedStyle(dom).fontSize);

    if (width > EMOJI_WIDTH) {
        text.style.fontSize = `${EMOJI_WIDTH / width}em`;
        text.style.lineHeight = '1';
    } else if (width > 0) {
        dom.style.padding = `0 ${(EMOJI_WIDTH - width) / 2}em`;
    }
}

export function $isEmojiNode(
    node: LexicalNode | null | undefined,
): node is EmojiNode {
    return node instanceof EmojiNode;
}

export function $createEmojiNode(
    emojiData: { imageUrl: string, emoji: string },
): EmojiNode {
    return new EmojiNode(emojiData.imageUrl, emojiData.emoji).setMode('token');
}
