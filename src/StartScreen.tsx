import { useEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { emptyDocument, type Document } from './core/document'
import { sampleDocument } from './core/sample'
import { dispatch, getDocument } from './core/store'
import { importXlsx, type ImportSummary as Summary } from './import/toDocument'
import { ImportError } from './import/xlsx'

/** The whole document swapped for another, as one edit (so it can be undone). */
const replaceWith = (_doc: Document, next: Document) => next

const isEmpty = (doc: Document) => !Object.keys(doc.model.nodes).length && !Object.keys(doc.notes).length && !Object.keys(doc.texts).length

/** Replaces the canvas, asking first if there's anything on it. Returns whether it did. */
function replaceCanvas(next: Document): boolean {
  if (!isEmpty(getDocument()) && !window.confirm('This replaces everything on the canvas. You can undo it with ⌘Z / Ctrl+Z.')) return false
  dispatch(replaceWith, next)
  return true
}

/**
 * How to start: a blank canvas, a model imported from Excel, or the sample.
 * Shown on a first visit, and from the sidebar's "New" (closable then, back to the canvas as it was).
 */
export function StartScreen({ closable, onClose }: { closable: boolean; onClose: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<Summary>()
  const { fitView } = useReactFlow()

  // Once the new canvas has been drawn (and its nodes measured), show all of it.
  const fitSoon = () => requestAnimationFrame(() => requestAnimationFrame(() => fitView({ maxZoom: 1, padding: 0.1 })))

  useEffect(() => {
    if (!closable) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closable, onClose])

  const start = (doc: Document) => {
    if (!replaceCanvas(doc)) return
    fitSoon()
    onClose()
  }

  const importFile = async (file: File) => {
    setProblem(undefined)
    if (!/\.xlsx$/i.test(file.name)) {
      setProblem(file.name.toLowerCase().endsWith('.xls') ? 'This is an older Excel file (.xls). Open it in Excel and save it as .xlsx first.' : 'Choose an Excel workbook (.xlsx).')
      return
    }
    setBusy(true)
    try {
      const imported = importXlsx(new Uint8Array(await file.arrayBuffer()))
      if (!replaceCanvas(imported.doc)) return
      fitSoon()
      setSummary(imported.summary)
    } catch (e) {
      setProblem(e instanceof ImportError ? e.message : `This file couldn't be imported (${e instanceof Error ? e.message : String(e)}).`)
    } finally {
      setBusy(false)
    }
  }

  if (summary) return <ImportSummary summary={summary} onClose={onClose} />

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="start-title">
      <div className="start">
        {closable && (
          <button type="button" className="start__close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        )}
        <h1 id="start-title" className="start__title">
          Start a model
        </h1>
        <div className="start__options">
          <button type="button" className="start__option" onClick={() => start(emptyDocument())}>
            <strong>Blank canvas</strong>
            <span>Build a model from scratch.</span>
          </button>
          <button type="button" className="start__option" disabled={busy} onClick={() => fileInput.current?.click()}>
            <strong>{busy ? 'Importing…' : 'Import from Excel'}</strong>
            <span>An operating model (.xlsx): line items down the side, years across the top.</span>
          </button>
          <button type="button" className="start__option" onClick={() => start(sampleDocument())}>
            <strong>Sample</strong>
            <span>Profit from Revenue and Costs, with notes.</span>
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = '' // so choosing the same file again still imports it
            if (file) void importFile(file)
          }}
        />
        {problem && (
          <p className="start__problem" role="alert">
            {problem}
          </p>
        )}
        <p className="start__fine-print">Files are read in this browser; nothing is uploaded.</p>
      </div>
    </div>
  )
}

/** What an import carried over, and what to check. */
function ImportSummary({ summary: s, onClose }: { summary: Summary; onClose: () => void }) {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="summary-title">
      <div className="start start--summary">
        <h1 id="summary-title" className="start__title">
          Imported “{s.sheet}”
        </h1>
        <p className="summary__counts">
          Values from <strong>{s.column}</strong> · {plural(s.formulas, 'formula')} · {plural(s.inputs, 'input')}
          {s.empty > 0 && ` (${s.empty} empty)`} · {plural(s.texts, 'text block')}
        </p>

        {s.notCarriedOver.length > 0 && (
          <section>
            <h2>Imported as values</h2>
            <p className="summary__hint">Their Excel formulas couldn't be carried over, so they show Excel's result and have no arrows in.</p>
            <ul>
              {s.notCarriedOver.map((x) => (
                <li key={x.name}>
                  <strong>{x.name}</strong>: {x.reason}
                </li>
              ))}
            </ul>
          </section>
        )}

        {s.differs.length > 0 && (
          <section>
            <h2>Different from Excel</h2>
            <p className="summary__hint">These calculate to something other than what Excel saved. Worth checking their units.</p>
            <ul>
              {s.differs.map((x) => (
                <li key={x.name}>
                  <strong>{x.name}</strong>: {x.here} here, {x.excel} in Excel
                </li>
              ))}
            </ul>
          </section>
        )}

        {s.renamed.length > 0 && (
          <section>
            <h2>Renamed</h2>
            <p className="summary__hint">Names must be different, so repeated ones were named after the line above.</p>
            <ul>
              {s.renamed.map((x) => (
                <li key={x.to}>
                  {x.from} → <strong>{x.to}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}

        {s.otherSheets.length > 0 && <p className="summary__hint">Only the first sheet with numbers was imported. Not imported: {s.otherSheets.join(', ')}.</p>}

        <div className="summary__actions">
          <span className="summary__hint">Undo with ⌘Z / Ctrl+Z.</span>
          <button type="button" className="summary__done" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
