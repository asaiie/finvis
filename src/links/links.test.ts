import { describe, expect, it } from 'vitest'
import { fromEditable, isUrl, linkTargets, openLinkQuery, safeHref, splitLinks, toEditable, type LinkTarget } from './links'
import { addNote, addNode, setLabel, updateNote } from '../core/actions'
import { emptyDocument } from '../core/document'

const at = (x: number, y: number) => ({ x, y })

const targets: LinkTarget[] = [
  { id: 'rev1', kind: 'node', name: 'Revenue' },
  { id: 'rev2', kind: 'node', name: 'Revenue' },
  { id: 'cost', kind: 'node', name: 'Costs' },
  { id: 'n1', kind: 'note', name: 'Take rate' },
  { id: 'n4', kind: 'note', name: 'Note 4' },
]

describe('linkTargets', () => {
  it('lists nodes and notes, with fallback names', () => {
    let doc = addNode(emptyDocument(), 'a', at(0, 0))
    doc = setLabel(addNode(doc, 'b', at(0, 0)), 'b', 'Costs')
    doc = updateNote(addNote(doc, 'n', at(0, 0), at(0, 0)), 'n', { title: 'Take rate' })
    doc = addNote(doc, 'm', at(0, 0), at(0, 0))
    expect(linkTargets(doc).map((t) => `${t.kind}:${t.name}`)).toEqual(['node:Untitled node', 'node:Costs', 'note:Take rate', 'note:Note 2'])
  })
})

describe('linkTargets cache', () => {
  it('gives the same list until a node or note changes, then a fresh one', () => {
    let doc = setLabel(addNode(emptyDocument(), 'a', at(0, 0)), 'a', 'Revenue')
    doc = addNote(doc, 'n', at(0, 0), at(0, 0))
    const all = linkTargets(doc)
    const nodesOnly = linkTargets(doc, { nodesOnly: true })
    expect(linkTargets(doc)).toBe(all)
    expect(linkTargets(doc, { nodesOnly: true })).toBe(nodesOnly)
    expect(linkTargets({ ...doc, layout: { a: at(9, 9) } })).toBe(all) // moving things doesn't matter

    const renamed = setLabel(doc, 'a', 'Net revenue')
    expect(linkTargets(renamed, { nodesOnly: true }).map((t) => t.name)).toEqual(['Net revenue'])
    expect(toEditable('[[a]]', linkTargets(renamed, { nodesOnly: true })).text).toBe('[[Net revenue]]')

    const retitled = updateNote(doc, 'n', { title: 'Take rate' })
    expect(linkTargets(retitled).map((t) => t.name)).toEqual(['Revenue', 'Take rate'])
    expect(linkTargets(retitled, { nodesOnly: true })).toBe(nodesOnly) // notes don't affect the node list
  })
})

describe('internal links', () => {
  it('shows ids as names while editing, and round-trips unchanged', () => {
    const stored = 'See [[rev2]] and [[rev1]], also [[n1]] and [[gone-id]].'
    const edit = toEditable(stored, targets)
    expect(edit.text).toBe('See [[Revenue]] and [[Revenue]], also [[Take rate]] and [[gone-id]].')
    expect(fromEditable(edit.text, edit.picks, targets)).toBe(stored)
  })

  it('keeps two links with the same name pointing at their own targets', () => {
    const picks = [{ name: 'Revenue', id: 'rev2' }, { name: 'Revenue', id: 'rev1' }]
    expect(fromEditable('[[Revenue]] then [[Revenue]]', picks, targets)).toBe('[[rev2]] then [[rev1]]')
  })

  it('matches a name typed by hand, ignoring case; keeps unknown names as typed', () => {
    expect(fromEditable('cost is [[costs]]', [], targets)).toBe('cost is [[cost]]')
    expect(fromEditable('[[Note 4]]', [], targets)).toBe('[[n4]]')
    expect(fromEditable('[[Nope]]', [], targets)).toBe('[[Nope]]')
  })

  it('finds the [[ being typed at the caret', () => {
    expect(openLinkQuery('see [[Rev', 9)).toEqual({ start: 4, query: 'Rev', end: 9 })
    expect(openLinkQuery('see [[Rev]] ', 12)).toBeUndefined()
    expect(openLinkQuery('[[Re\nx', 7)).toBeUndefined()
  })

  it('replaces a whole existing link when the caret is inside it', () => {
    const replace = (text: string, caret: number) => {
      const q = openLinkQuery(text, caret)!
      return text.slice(0, q.start) + '[[Costs]]' + text.slice(q.end)
    }
    expect(replace('see [[linkname]] ok', 6)).toBe('see [[Costs]] ok')
    expect(replace('see [[linkname]] ok', 10)).toBe('see [[Costs]] ok')
    expect(replace('a [[co and [[x]]', 6)).toBe('a [[Costs]] and [[x]]')
  })
})

describe('external links', () => {
  it('reads [name](url) and bare URLs', () => {
    expect(splitLinks('See the [Q3 call](https://investors.example.com/q3) for details.')).toEqual([
      'See the ',
      { kind: 'external', href: 'https://investors.example.com/q3', text: 'Q3 call' },
      ' for details.',
    ])
    expect(splitLinks('Source: https://www.sec.gov/edgar?x=1.')).toEqual([
      'Source: ',
      { kind: 'external', href: 'https://www.sec.gov/edgar?x=1', text: 'sec.gov' },
      '.',
    ])
    expect(splitLinks('(https://example.com/a) in parens')).toEqual([
      '(',
      { kind: 'external', href: 'https://example.com/a', text: 'example.com' },
      ') in parens',
    ])
  })

  it('adds https:// when there is no scheme; only http(s) and mailto are clickable', () => {
    expect(splitLinks('[report](sec.gov/filing)')).toEqual([{ kind: 'external', href: 'https://sec.gov/filing', text: 'report' }])
    expect(splitLinks('[mail](mailto:a@example.com)')).toEqual([{ kind: 'external', href: 'mailto:a@example.com', text: 'mail' }])
    expect(splitLinks('[evil](javascript:alert)')).toEqual(['[evil](javascript:alert)'])
    expect(safeHref('javascript:alert(1)')).toBeUndefined()
  })

  it('mixes with internal links, and leaves plain brackets alone', () => {
    expect(splitLinks('Mixed [[revenue]] and [doc](https://example.com)')).toEqual([
      'Mixed ',
      { kind: 'internal', id: 'revenue' },
      ' and ',
      { kind: 'external', href: 'https://example.com', text: 'doc' },
    ])
    expect(splitLinks('not a link: [just brackets] and (parens)')).toEqual(['not a link: [just brackets] and (parens)'])
  })

  it('recognises a pasted URL', () => {
    expect([isUrl('https://a.com/x'), isUrl('www.a.com'), isUrl('hello world'), isUrl('a.com')]).toEqual([true, true, false, false])
  })
})
