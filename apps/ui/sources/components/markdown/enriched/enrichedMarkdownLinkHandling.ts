import { isExternallyOpenableMarkdownLink, normalizeMarkdownLinkUrl, readInlineCodeExternalUrl } from '../markdownLinkPolicy';
import { readMarkdownInlineCode } from '../markdownSyntax';
import { openExternalUrl } from '@/utils/url/openExternalUrl';
import {
    isStreamingIncompleteLinkHref,
    STREAMING_INCOMPLETE_LINK_HREF,
} from '../streaming/streamingMarkdownRepairConfig';

export { normalizeMarkdownLinkUrl } from '../markdownLinkPolicy';

const autolinkTargetPattern = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|www\.)/;

function indexClosingMarkdownDelimiters(value: string): ReadonlyMap<number, number> {
    const closingByOpening = new Map<number, number>();
    const squareBracketStack: number[] = [];
    const parenthesisStack: number[] = [];

    for (let index = 0; index < value.length; index += 1) {
        const char = value[index];
        if (char === '\\') {
            index += 1;
            continue;
        }
        if (char === '[') {
            squareBracketStack.push(index);
            continue;
        }
        if (char === '(') {
            parenthesisStack.push(index);
            continue;
        }
        if (char === ']') {
            const opening = squareBracketStack.pop();
            if (opening != null) closingByOpening.set(opening, index);
            continue;
        }
        if (char !== ')') continue;
        const opening = parenthesisStack.pop();
        if (opening != null) closingByOpening.set(opening, index);
    }

    return closingByOpening;
}

function extractMarkdownLinkDestination(raw: string): Readonly<{
    destination: string;
    suffix: string;
}> | null {
    const trimmed = raw.trimStart();
    if (!trimmed) return null;

    if (trimmed.startsWith('<')) {
        const closingIndex = trimmed.indexOf('>');
        if (closingIndex <= 1) return null;
        return {
            destination: trimmed.slice(1, closingIndex),
            suffix: trimmed.slice(closingIndex + 1),
        };
    }

    let depth = 0;
    let index = 0;
    for (; index < trimmed.length; index += 1) {
        const char = trimmed[index];
        if (char === '\\') {
            index += 1;
            continue;
        }
        if (char === '(') {
            depth += 1;
            continue;
        }
        if (char === ')') {
            if (depth === 0) break;
            depth -= 1;
            continue;
        }
        if (/\s/.test(char) && depth === 0) {
            break;
        }
    }

    const destination = trimmed.slice(0, index);
    if (!destination) return null;
    return {
        destination,
        suffix: trimmed.slice(index),
    };
}

function normalizeExplicitMarkdownLinks(markdown: string): string {
    const codes = readMarkdownInlineCode(markdown);
    const hasExplicitLink = markdown.includes('](');
    // Only an explicit link or inline code is rewritten. Without either, the delimiter index below
    // would scan the whole text again on every stream delta.
    if (!hasExplicitLink && codes.length === 0) return markdown;

    const closingDelimiters = hasExplicitLink
        ? indexClosingMarkdownDelimiters(markdown)
        : new Map<number, number>();
    const chunks: string[] = [];
    let copiedUntil = 0;
    let index = 0;
    let codeIndex = 0;
    let nextBracket = hasExplicitLink ? markdown.indexOf('[') : -1;

    for (;;) {
        if (nextBracket >= 0 && nextBracket < index) nextBracket = markdown.indexOf('[', index);
        while (codeIndex < codes.length && codes[codeIndex]!.from < index) codeIndex += 1;

        const code = codes[codeIndex];
        if (code && (nextBracket < 0 || code.from < nextBracket)) {
            const url = code.explicitLink ? null : readInlineCodeExternalUrl(code.text);
            if (url) {
                const rawCode = markdown.slice(code.from, code.to);
                chunks.push(markdown.slice(copiedUntil, code.from), `[${rawCode}](<${url.replace(/&/g, '\\$&')}>)`);
                copiedUntil = code.to;
            }
            index = code.to;
            continue;
        }
        if (nextBracket < 0) break;

        const linkStart = nextBracket;
        index = linkStart + 1;
        if (markdown[linkStart - 1] === '!') continue;

        const labelEnd = closingDelimiters.get(linkStart) ?? -1;
        if (labelEnd < 0 || markdown[labelEnd + 1] !== '(') continue;

        const destinationStart = labelEnd + 1;
        const destinationEnd = closingDelimiters.get(destinationStart) ?? -1;
        if (destinationEnd < 0) continue;

        const label = markdown.slice(linkStart + 1, labelEnd);
        const rawDestination = markdown.slice(destinationStart + 1, destinationEnd);
        const extracted = extractMarkdownLinkDestination(rawDestination);
        if (!extracted) {
            index = destinationEnd + 1;
            continue;
        }

        chunks.push(markdown.slice(copiedUntil, linkStart));
        copiedUntil = destinationEnd + 1;
        index = copiedUntil;

        // A link whose URL is still streaming carries the repair placeholder. It is not an
        // openable destination — `normalizeMarkdownLinkUrl` rejects it, and that rejection
        // is what keeps a press inert — but it must survive as a destination so the label
        // renders inside its Link node from first paint instead of re-parenting when the
        // real URL arrives.
        const normalizedDestination = isStreamingIncompleteLinkHref(extracted.destination)
            ? STREAMING_INCOMPLETE_LINK_HREF
            : normalizeMarkdownLinkUrl(extracted.destination);
        chunks.push(normalizedDestination
            ? `[${label}](${normalizedDestination}${extracted.suffix})`
            : label);
    }

    chunks.push(markdown.slice(copiedUntil));
    return chunks.join('');
}

/**
 * Transcript Markdown images fail closed. Structured session media is the only
 * current image path with an authenticated owner, size bounds, and an explicit
 * preview grant; arbitrary Markdown destinations never reach the package image
 * renderer. Keep the alt text so the content remains readable and accessible.
 */
export function applyEnrichedMarkdownImagePolicy(markdown: string): string {
    // Text without `![` holds no image. Return it before the full delimiter scan, which would
    // otherwise run on every stream delta.
    if (!markdown.includes('![')) return markdown;

    const closingDelimiters = indexClosingMarkdownDelimiters(markdown);
    const chunks: string[] = [];
    const frames: Array<{
        cursor: number;
        end: number;
    }> = [{
        cursor: 0,
        end: markdown.length,
    }];

    while (frames.length > 0) {
        const frame = frames[frames.length - 1]!;
        if (frame.cursor >= frame.end) {
            frames.pop();
            continue;
        }

        const imageStart = markdown.indexOf('![', frame.cursor);
        if (imageStart < 0 || imageStart >= frame.end) {
            chunks.push(markdown.slice(frame.cursor, frame.end));
            frame.cursor = frame.end;
            continue;
        }
        if (imageStart > frame.cursor) {
            chunks.push(markdown.slice(frame.cursor, imageStart));
            frame.cursor = imageStart;
        }

        const labelStart = imageStart + 1;
        const labelEnd = closingDelimiters.get(labelStart) ?? -1;
        if (labelEnd < 0 || labelEnd >= frame.end) {
            chunks.push(markdown[imageStart]!);
            frame.cursor += 1;
            continue;
        }

        const destinationStart = labelEnd + 1;
        let imageEnd = labelEnd;
        if (markdown[destinationStart] === '(') {
            const destinationEnd = closingDelimiters.get(destinationStart) ?? -1;
            if (destinationEnd < 0 || destinationEnd >= frame.end) {
                chunks.push(markdown[imageStart]!);
                frame.cursor += 1;
                continue;
            }
            imageEnd = destinationEnd;
        }

        if (markdown[destinationStart] === '[') {
            const referenceEnd = closingDelimiters.get(destinationStart) ?? -1;
            if (referenceEnd >= 0 && referenceEnd < frame.end) {
                imageEnd = referenceEnd;
            }
        }

        // CommonMark shortcut references (`![alt]`) can resolve through a later
        // definition, so a complete image label must also fail closed when no
        // explicit destination immediately follows it.
        frame.cursor = imageEnd + 1;
        frames.push({
            cursor: labelStart + 1,
            end: labelEnd,
        });
    }

    return chunks.join('');
}

function normalizeMarkdownAutolinks(markdown: string): string {
    return markdown.replace(/<([^>\n]+)>/g, (fullMatch, rawTarget: string) => {
        if (!autolinkTargetPattern.test(rawTarget)) {
            return fullMatch;
        }

        const normalized = normalizeMarkdownLinkUrl(rawTarget);
        return normalized ? `<${normalized}>` : rawTarget;
    });
}

export function sanitizeEnrichedMarkdownLinkTargets(markdown: string): string {
    const value = applyEnrichedMarkdownImagePolicy(String(markdown ?? ''));
    return normalizeMarkdownAutolinks(normalizeExplicitMarkdownLinks(value));
}

export async function openMarkdownLinkUrl(raw: string, onLinkPress?: (url: string) => boolean | void): Promise<boolean> {
    const normalized = normalizeMarkdownLinkUrl(raw);
    if (!normalized) return false;
    if (onLinkPress?.(normalized) === true) return true;
    if (!isExternallyOpenableMarkdownLink(normalized)) return false;
    return openExternalUrl(normalized);
}
