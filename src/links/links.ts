import type { Document } from '../core/document'

/**
 * Links in text, Obsidian-style.
 *
 * Stored text holds each link as [[<id>]], the target's permanent hidden id, so renaming the target
 * updates every link to it and duplicate names never mix links up. While editing, the same link reads
 * [[<name>]] (the node's label or the note's title); it's turned back into an id when the edit is saved.
 */
const LINK_PATTERN = /\[\[([^[\]\n]+)\]\]/g

/** Something a link can point to: a node or a note. `name` is how it reads in [[...]] while editing. */
export type LinkTarget = { id: string; kind: 'node' | 'note'; name: string }

/** A link inserted from the [[ menu during this edit: which name in the text stands for which id. */
export type LinkPick = { name: string; id: string }

type Nodes = Document['model']['nodes']
type Notes = Document['notes']

// Cached by the nodes and notes maps, which are replaced whenever anything in them changes (a rename
// included), so a cached list is never stale. Every calculated node's tooltip asks for these on every
// change to the document; without the cache that's (formula nodes × all nodes) work each time.
const nodeTargetsCache = new WeakMap<Nodes, LinkTarget[]>()
const allTargetsCache = new WeakMap<Nodes, WeakMap<Notes, LinkTarget[]>>()

function nodeTargets(nodes: Nodes): LinkTarget[] {
  let targets = nodeTargetsCache.get(nodes)
  if (!targets) {
    targets = Object.values(nodes).map((v): LinkTarget => ({ id: v.id, kind: 'node', name: v.label || 'Untitled node' }))
    nodeTargetsCache.set(nodes, targets)
  }
  return targets
}

/**
 * Everything a link can point to. With `nodesOnly` (formulas), just the nodes.
 * The list is cached and shared: don't change it.
 */
export function linkTargets(doc: Document, { nodesOnly = false }: { nodesOnly?: boolean } = {}): LinkTarget[] {
  const nodes = nodeTargets(doc.model.nodes)
  if (nodesOnly) return nodes
  let byNotes = allTargetsCache.get(doc.model.nodes)
  if (!byNotes) allTargetsCache.set(doc.model.nodes, (byNotes = new WeakMap()))
  let targets = byNotes.get(doc.notes)
  if (!targets) {
    targets = [...nodes, ...Object.values(doc.notes).map((n): LinkTarget => ({ id: n.id, kind: 'note', name: n.title || `Note ${n.number}` }))]
    byNotes.set(doc.notes, targets)
  }
  return targets
}

// The id → target lookup for a list of targets, built once per list.
const byIdCache = new WeakMap<LinkTarget[], Map<string, LinkTarget>>()
function byIdOf(targets: LinkTarget[]): Map<string, LinkTarget> {
  let byId = byIdCache.get(targets)
  if (!byId) {
    byId = new Map(targets.map((t) => [t.id, t]))
    byIdCache.set(targets, byId)
  }
  return byId
}

/** Stored text → text to edit: [[<id>]] becomes [[<name>]]. Links whose target is gone keep their text. */
export function toEditable(stored: string, targets: LinkTarget[]): { text: string; picks: LinkPick[] } {
  const byId = byIdOf(targets)
  const picks: LinkPick[] = []
  const text = stored.replace(LINK_PATTERN, (token, id: string) => {
    const target = byId.get(id)
    if (!target) return token
    picks.push({ name: target.name, id })
    return `[[${target.name}]]`
  })
  return { text, picks }
}

/**
 * Edited text → stored text: each [[<name>]] becomes [[<id>]].
 * A name first matches the links that were already there or picked from the menu (in order, so two
 * links to different "Revenue" nodes stay distinct); a name typed by hand matches a target by name.
 * A name that matches nothing is kept as typed, and shows as a broken link.
 */
export function fromEditable(text: string, picks: LinkPick[], targets: LinkTarget[]): string {
  const unused = [...picks]
  return text.replace(LINK_PATTERN, (token, name: string) => {
    const i = unused.findIndex((p) => p.name === name)
    if (i !== -1) return `[[${unused.splice(i, 1)[0].id}]]`
    const typed = name.trim().toLowerCase()
    const target = targets.find((t) => t.name.toLowerCase() === typed)
    return target ? `[[${target.id}]]` : token
  })
}

/**
 * External links:
 * - [name](url), Markdown-style, shown as "name";
 * - a bare URL (https://… or www.…), shown as its domain so long URLs don't clutter the text.
 * Only http(s) and mailto become clickable; a URL with no scheme gets https://.
 */
const MARKDOWN_LINK = /\[([^[\]\n]+)\]\(([^()\s]+)\)/
const BARE_URL = /(?:https?:\/\/|www\.)[^\s<>()[\]]+/
const ANY_LINK = new RegExp(`${LINK_PATTERN.source}|${MARKDOWN_LINK.source}|${BARE_URL.source}`, 'gi')
const TRAILING_PUNCTUATION = /[.,;:!?'"]+$/

/** A URL that's safe to open, with https:// added if it has no scheme; undefined for anything else (e.g. javascript:). */
export function safeHref(url: string): string | undefined {
  const u = url.trim()
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return undefined
  return `https://${u}`
}

/** Whether pasted text is just a URL (so pasting it over a selection makes a [selection](url) link). */
export function isUrl(text: string): boolean {
  return /^(https?:\/\/|www\.|mailto:)\S+$/i.test(text.trim())
}

function domainOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}

export type TextPart = string | { kind: 'internal'; id: string } | { kind: 'external'; href: string; text: string }

/** Stored text split into plain runs, internal [[links]] and external links. */
export function splitLinks(stored: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  const pushText = (text: string) => {
    if (!text) return
    const prev = parts[parts.length - 1]
    if (typeof prev === 'string') parts[parts.length - 1] = prev + text
    else parts.push(text)
  }
  for (const match of stored.matchAll(ANY_LINK)) {
    const [token, internalId, mdText, mdUrl] = match
    pushText(stored.slice(last, match.index))
    last = match.index + token.length
    if (internalId !== undefined) {
      parts.push({ kind: 'internal', id: internalId })
    } else if (mdText !== undefined) {
      const href = safeHref(mdUrl)
      if (href) parts.push({ kind: 'external', href, text: mdText })
      else pushText(token)
    } else {
      // A bare URL: leave sentence punctuation after it ("see sec.gov.") out of the link.
      const url = token.replace(TRAILING_PUNCTUATION, '')
      last = match.index + url.length
      const href = safeHref(url)
      if (href) parts.push({ kind: 'external', href, text: domainOf(href) })
      else pushText(url)
    }
  }
  pushText(stored.slice(last))
  return parts
}

/**
 * The [[ link being typed or changed at the caret, if any: where it starts, what's typed between [[ and
 * the caret, and where it ends. If the caret is inside an existing [[...]], `end` is after its ]], so
 * picking a target replaces that whole link rather than leaving the old name and brackets behind.
 */
export function openLinkQuery(text: string, caret: number): { start: number; query: string; end: number } | undefined {
  const before = text.slice(0, caret)
  const start = before.lastIndexOf('[[')
  if (start === -1) return undefined
  const query = before.slice(start + 2)
  if (/[[\]\n]/.test(query)) return undefined
  const rest = text.slice(caret).match(/^[^[\]\n]*\]\]/)
  return { start, query, end: caret + (rest ? rest[0].length : 0) }
}
