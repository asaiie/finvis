import type { CSSProperties, ReactNode } from 'react'
import { Handle, NodeToolbar, Position, useConnection, type NodeProps } from '@xyflow/react'
import { EditableText } from './EditableText'
import { editableNumber, formatCalculated, formatNumber, parseNumber } from '../core/numbers'
import type { Node, NodeKind } from '../core/document'
import { chooseKind, setFormula, setLabel, setNumber, setTextValue, setToggle } from '../core/actions'
import { dispatch, getDocument, useDocument } from '../core/store'
import { formulaCreatesCycle, parsedFormula } from '../core/graph'
import { computeValues, describeError } from '../core/engine'
import { useRipple } from '../canvas/rippleStore'
import { isFormula, NUMBER_COMMA_ERROR } from '../core/formula/parse'
import { linkTargets, toEditable } from '../links/links'
import type { ModelNodeType } from '../canvas/toFlow'
import { useNotesOnScreen } from '../canvas/notesOnScreen'

const KINDS: { kind: NodeKind; label: string }[] = [
  { kind: 'number', label: 'Number' },
  { kind: 'toggle', label: 'Yes/No' },
  { kind: 'text', label: 'Text' },
]

// Yes / No. Clicking the chosen answer again clears it.
function Toggle({ value, onChange }: { value: boolean | null; onChange: (value: boolean | null) => void }) {
  return (
    <div className="model-toggle nodrag" role="radiogroup" aria-label="Answer">
      {[true, false].map((option) => (
        <button
          key={String(option)}
          type="button"
          role="radio"
          aria-checked={value === option}
          className={`model-toggle__option ${option ? 'is-yes' : 'is-no'}${value === option ? ' is-on' : ''}`}
          onClick={() => onChange(value === option ? null : option)}
        >
          {option ? 'Yes' : 'No'}
        </button>
      ))}
    </div>
  )
}

type NumberNode = Extract<Node, { kind: 'number' }>

/**
 * A number: typed in, or calculated from a formula (start with =, type [[ to use another node).
 * A calculated number shows its result with a small "=" badge, or what's wrong; hover for the formula.
 */
function NumberValue({ node: v }: { node: NumberNode }) {
  const formula = v.formula
  const notesOnScreen = useNotesOnScreen()
  const result = useDocument((s) => (formula === undefined ? undefined : computeValues(s.doc)[v.id]))
  // The formula with node names, and the error in words (both follow renames).
  const readable = useDocument((s) => (formula === undefined ? undefined : toEditable(formula, linkTargets(s.doc, { nodesOnly: true })).text))
  // Selected as strings: a selector must return the same value while nothing changes, and a new object never is.
  const errorShort = useDocument((s) => (result && !result.ok ? describeError(result.error, s.doc).short : undefined))
  const errorLong = useDocument((s) => (result && !result.ok ? describeError(result.error, s.doc).long : undefined))

  // Shown rounded; the exact value is on hover (and in the edit box).
  let display: ReactNode = v.value === null ? '' : formatNumber(v.value, v.unit)
  let title: string | undefined = v.value === null ? undefined : editableNumber(v.value, v.unit)
  if (result) {
    display = result.ok ? (
      <>
        <span className="formula-badge" aria-label="Calculated">
          =
        </span>
        {formatCalculated(result.value, result.unit)}
      </>
    ) : (
      <span className="model-node__error">{errorShort}</span>
    )
    // The formula, then the exact result (the node shows it rounded) or what's wrong.
    const exact = result.ok ? `= ${editableNumber(result.value, result.unit)}` : undefined
    title = `${readable}\n${errorLong ?? exact}`
  }

  return (
    <EditableText
      className={`model-node__value${result && !result.ok ? ' has-error' : ''}${formula === undefined ? ' is-input' : ''}`}
      display={display}
      title={title}
      placeholder="Value"
      initial={formula ?? editableNumber(v.value, v.unit)}
      links={{ selfId: v.id, nodesOnly: true }}
      validate={(text) => {
        if (isFormula(text)) {
          // Other mistakes are saved and shown on the node; commas in numbers are common enough to catch here.
          const parsed = parsedFormula(text.trim())
          if (!parsed.ok && parsed.error.message === NUMBER_COMMA_ERROR) return NUMBER_COMMA_ERROR
          return formulaCreatesCycle(getDocument(), v.id, text.trim()) ? 'Cycles are not allowed' : undefined
        }
        return parseNumber(text, v.unit) ? undefined : "Formulae must start with '='"
      }}
      onCommit={(text) => {
        if (isFormula(text)) {
          dispatch(setFormula, v.id, text.trim(), notesOnScreen())
          return
        }
        const parsed = parseNumber(text, v.unit)
        if (parsed) dispatch(setNumber, v.id, parsed.value, parsed.unit, notesOnScreen())
      }}
    />
  )
}

// The value area under the label, by kind.
function Value({ node: v }: { node: Node }) {
  switch (v.kind) {
    case null:
      return <div className="model-node__value model-node__value--unset">Choose a kind</div>
    case 'number':
      return <NumberValue node={v} />
    case 'toggle':
      return <Toggle value={v.value} onChange={(value) => dispatch(setToggle, v.id, value)} />
    case 'text':
      return (
        <EditableText
          className="model-node__value model-node__value--text"
          display={v.value}
          placeholder="Text"
          initial={v.value}
          multiline
          links={{ selfId: v.id }}
          onCommit={(text) => dispatch(setTextValue, v.id, text.trim())}
        />
      )
  }
}

// Above a new node: pick its kind. Shown until a kind is chosen, then never again (the kind is fixed).
function KindPicker({ id }: { id: string }) {
  return (
    <NodeToolbar isVisible offset={8}>
      <div className="kind-picker" role="group" aria-label="Choose a kind">
        {KINDS.map((k) => (
          <button key={k.kind} type="button" className="kind-picker__option" onClick={() => dispatch(chooseKind, id, k.kind)}>
            {k.label}
          </button>
        ))}
      </div>
    </NodeToolbar>
  )
}

/**
 * While an edit ripples through the model: a ring that pulses when the change reaches this node,
 * pastel red if the node now has an error. Keyed by the ripple, so a new edit restarts it.
 * (The change chip is drawn above everything, in canvas/RippleChips.)
 */
function RippleMarks({ id }: { id: string }) {
  const active = useRipple((s) => s.active)
  const mark = active?.ripple.nodes[id]
  if (!active || !mark) return null
  return (
    <span
      key={active.play}
      className={`ripple-ring${mark.outcome === 'error' ? ' is-error' : ''}`}
      style={{ '--ripple-step': mark.step } as CSSProperties}
      aria-hidden
    />
  )
}

// Invisible strips along each side of the node. Dragging from one starts a connection;
// dragging from the middle of the node moves it.
const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left]

/** A node in the model, drawn as a rounded rectangle: label, and a value by kind. */
export function ModelNode({ id, data, selected }: NodeProps<ModelNodeType>) {
  // While the user is dragging a connection from another node, this whole node becomes a drop target.
  const isDropCandidate = useConnection((c) => c.inProgress && c.fromNode.id !== id)
  const isDropHover = useConnection((c) => c.inProgress && c.fromNode.id !== id && c.toNode?.id === id)

  const classes = ['model-node', `model-node--${data.kind ?? 'unset'}`]
  if (selected) classes.push('is-selected')
  if (isDropCandidate) classes.push('is-drop-candidate')
  if (isDropHover) classes.push('is-drop-hover')

  return (
    <div className={classes.join(' ')}>
      {SIDES.map((side) => (
        <Handle key={side} id={side} type="source" position={side} className={`model-handle model-handle--${side}`} />
      ))}
      <Handle type="target" position={Position.Top} className="model-handle model-handle--target" />

      <EditableText
        className="model-node__label"
        display={data.label}
        placeholder="Label"
        initial={data.label}
        onCommit={(text) => dispatch(setLabel, id, text.trim())}
      />

      <Value node={data} />
      {data.kind === null && <KindPicker id={id} />}
      <RippleMarks id={id} />
    </div>
  )
}
