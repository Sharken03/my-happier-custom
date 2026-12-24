import { describe, expect, it } from 'vitest';

import { createMarkdownSyntaxHistory, parseMarkdownSyntax } from './markdownSyntax';
import { splitMarkdownRenderSegments } from './rendering/splitMarkdownRenderSegments';
import { preprocessStreamingMarkdown } from './streaming/preprocessStreamingMarkdown';

const documents: Record<string, string> = {
    prose: '# Title\n\nFirst **bold** and *italic* text with `code`.\nSame paragraph, next line.\n\nSetext heading\n===\n\nSecond\n---\n\nLast [link](https://example.org/a_b) here.\n',
    lists: '- one\n- two\n  - nested **x**\n\n  loose text\n- three\n\n1. **Short title**\n\nLoose description.\n\n2. Next\n\n   ```js\n   const a = 1;\n   ```\n\nAfter the list.\n\n* [ ] task\n* [x] done\n',
    blocks: 'Intro\n\n```ts\nconst a = "# not a heading";\n\n- no list\n```\n\n| A | B |\n| --- | ---: |\n| 1 | 2 |\n| 3 | 4 |\n\n> quote\n> > nested\nlazy line\n\n    indented code\n\n    after a blank line\n\nEnd.\n\n***\n\n~~~\nopen fence\n',
    references: 'See [one] and [two][ref].\n\n[one]: https://example.org/1\n\nMore text.\n\n> [ref]: https://example.org/2\n\nTail [one].\n\n<options>\n<option>Yes</option>\n<option>No</option>\n</options>\n',
    html: '<div>\nblock\n\n</div>\n\nText <b>inline</b> &amp; more\\\nbreak.\n\n<!-- open\n\ncomment -->\n\nDone.\n',
};
documents.all = Object.values(documents).join('\n');

function describeTree(source: string, history?: ReturnType<typeof createMarkdownSyntaxHistory>): string {
    const nodes: string[] = [];
    parseMarkdownSyntax(source, history).iterate({ enter: (node) => { nodes.push(`${node.name}:${node.from}-${node.to}`); } });
    return nodes.join(' ');
}

describe('parseMarkdownSyntax with a history', () => {
    it.each(Object.entries(documents))('gives the full tree for each prefix of a growing text: %s', (_name, document) => {
        for (const step of [1, 3, 17]) {
            const history = createMarkdownSyntaxHistory();
            for (let end = 1; end <= document.length + step; end += step) {
                const source = document.slice(0, end);
                expect(describeTree(source, history), `step ${step}, end ${end}`).toBe(describeTree(source));
            }
        }
    });

    it.each(Object.entries(documents))('gives the full split when the repaired tail changes: %s', (_name, document) => {
        const history = createMarkdownSyntaxHistory();
        for (let end = 1; end <= document.length; end += 2) {
            const markdown = preprocessStreamingMarkdown(document.slice(0, end));
            const split = (syntaxHistory?: typeof history) => splitMarkdownRenderSegments({
                markdown, streamingMode: 'streaming', streamingRepair: 'prepared', syntaxHistory,
            });
            expect(split(history), `end ${end}`).toEqual(split());
        }
    });

    it('gives the full tree after an edit, a cut and a new text', () => {
        const history = createMarkdownSyntaxHistory();
        const all = documents.all!;
        for (const source of [all, all.replace('Second', 'Changed'), all.slice(0, 200), documents.html!, '', all]) {
            expect(describeTree(source, history)).toBe(describeTree(source));
        }
    });

    it('reuses the blocks before the change', () => {
        const history = createMarkdownSyntaxHistory();
        const text = Array.from({ length: 40 }, (_, index) => `Paragraph ${index} with **bold** text.`).join('\n\n');
        const before = new Set<unknown>();
        parseMarkdownSyntax(text, history).iterate({ enter: (node) => { if (node.name === 'Paragraph') before.add(node.node.toTree()); } });
        let reused = 0;
        parseMarkdownSyntax(`${text}\n\nNew tail`, history).iterate({ enter: (node) => { if (node.name === 'Paragraph' && before.has(node.node.toTree())) reused += 1; } });
        expect(before.size).toBe(40);
        expect(reused).toBeGreaterThan(35);
    });
});
