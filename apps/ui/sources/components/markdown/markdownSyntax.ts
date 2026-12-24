import { TreeFragment, type Tree } from '@lezer/common';
import { GFM, parser } from '@lezer/markdown';

const markdownParser = parser.configure(GFM);

/** The last parse of one growing text. Give the same object to each parse of that text. */
export type MarkdownSyntaxHistory = { last: Readonly<{ source: string; tree: Tree }> | null };

export function createMarkdownSyntaxHistory(): MarkdownSyntaxHistory {
    return { last: null };
}

function readCommonPrefixLength(left: string, right: string): number {
    if (right.startsWith(left)) return left.length;
    // Binary search over native string compares; a per-character loop is slow on Hermes.
    let same = 0;
    let different = Math.min(left.length, right.length) + 1;
    while (different - same > 1) {
        const middle = (same + different) >> 1;
        if (right.startsWith(left.slice(0, middle))) same = middle;
        else different = middle;
    }
    return same;
}

/**
 * With a history, the parser reuses the blocks before the first changed character, so a streamed
 * reply costs one parse of its tail per update. The tree is the same as without a history.
 */
export function parseMarkdownSyntax(source: string, history?: MarkdownSyntaxHistory): Tree {
    const last = history?.last ?? null;
    if (last?.source === source) return last.tree;
    let fragments: readonly TreeFragment[] | undefined;
    if (last) {
        const unchanged = readCommonPrefixLength(last.source, source);
        fragments = TreeFragment.applyChanges(TreeFragment.addTree(last.tree), [{
            fromA: unchanged,
            toA: last.source.length,
            fromB: unchanged,
            toB: source.length,
        }]);
    }
    const tree = markdownParser.parse(source, fragments);
    if (history) history.last = { source, tree };
    return tree;
}

export type MarkdownInlineCode = Readonly<{
    from: number;
    to: number;
    text: string;
    explicitLink?: Readonly<{
        from: number;
        to: number;
        labelFrom: number;
        labelTo: number;
        destination: string | null;
    }>;
}>;

export function readMarkdownInlineCode(source: string): MarkdownInlineCode[] {
    if (!source.includes('`')) return [];

    const codes: MarkdownInlineCode[] = [];
    parseMarkdownSyntax(source).iterate({
        enter(node) {
            if (node.name !== 'InlineCode') return;
            const marks = node.node.getChildren('CodeMark');
            if (marks.length !== 2) return;
            const [opening, closing] = marks;
            const literal = source.slice(opening.to, closing.from).replace(/\r\n?|\n/g, ' ');
            const text = literal.startsWith(' ') && literal.endsWith(' ') && literal.trim()
                ? literal.slice(1, -1)
                : literal;

            let parent = node.node.parent;
            while (parent && parent.name !== 'Link' && parent.name !== 'Image') parent = parent.parent;
            if (parent?.name === 'Image') return;
            const linkMarks = parent?.getChildren('LinkMark');
            const url = parent?.getChild('URL');
            const explicitLink = parent && linkMarks && linkMarks.length >= 2 ? {
                from: parent.from,
                to: parent.to,
                labelFrom: linkMarks[0].to,
                labelTo: linkMarks[1].from,
                destination: url ? source.slice(url.from, url.to).replace(/^<(.*)>$/, '$1') : null,
            } : undefined;
            codes.push({ from: node.from, to: node.to, text, explicitLink });
        },
    });
    return codes;
}
