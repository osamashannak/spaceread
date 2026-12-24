import assert from "node:assert/strict";
import test from "node:test";
import {findMatches, matchBoxes, readPdfText} from "../src/lib/pdf_text.ts";

// Each page is a list of lines, and each line a list of [text, x, width] pieces.
const read = (...pages) => readPdfText({
    numPages: pages.length,
    getPage: async number => ({
        getViewport: () => ({width: 1000, height: 1000, transform: [1, 0, 0, -1, 0, 1000]}),
        getTextContent: async () => ({
            styles: {},
            items: pages[number - 1].flatMap((line, row) => line.map(([str, x, width], index) => ({
                str, width, height: 10,
                dir: /\p{Script=Arabic}/u.test(str) ? "rtl" : "ltr",
                transform: [10, 0, 0, 10, x, 900 - row * 20],
                fontName: "f",
                hasEOL: index === line.length - 1,
            }))),
        }),
    }),
}, () => false);
const count = (pages, query) => findMatches(pages, query).length;

test("search ignores case, accents, quote styles and line breaks", async () => {
    const pages = await read([[["The student’s “Final", 0, 200]], [["answer” is a résumé", 0, 200]]], [], [[["ANSWER key", 0, 100]]], [[["\uf220\uf241\uf242\uf2bb\uf2cb 1", 0, 100]]]);
    assert.deepEqual(findMatches(pages, "answer").map(match => match.page), [1, 3]);
    for (const query of ["student's \"final  answer\"", "RESUME", "résumé"]) assert.equal(count(pages, query), 1, query);
    for (const query of ["", "  ", "finalanswer"]) assert.equal(count(pages, query), 0, query);
    assert.deepEqual(pages.map(page => page.text !== ""), [true, false, true, false]);
});

test("Arabic is found when its pieces are stored from left to right", async () => {
    const pages = await read([
        [["ص المحاضرة الأولى", 100, 300], [" ", 400, 5], ["ّخ", 401, 4], ["هذا مل", 405, 60]],
        [["المادة", 500, 40], ["CHEM", 440, 30], ["111", 470, 20], ["تشمل", 400, 30]],
        [["االقتصادي يشمل الأعمال", 300, 80]],
    ]);
    for (const query of ["ملخص المحاضرة", "ملخّص", "الاولى", "المادة CHEM111 تشمل", "الاقتصادي", "الاقتصادى", "يشمل", "تشمل", "الاعمال"]) {
        assert.equal(count(pages, query), 1, query);
    }
    assert.equal(count(pages, "التقرير"), 0);
});

test("a word stored in pieces gets one box, and a second line another", async () => {
    const pages = await read([[["e", 100, 10], ["ffi", 110, 20], ["cient", 130, 40]], [["office", 100, 60]]]);
    const [match] = findMatches(pages, "efficient office");
    const boxes = matchBoxes(pages[0], match).map(({left, width}) => [parseFloat(left), parseFloat(width)].map(Math.round));
    assert.deepEqual(boxes, [[10, 7], [10, 6]]);
});
